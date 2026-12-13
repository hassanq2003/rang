// Authoritative card-game server (Rang and Thulla).
// Local: npm run server   Hosted: node server/index.ts (PORT from env)
import { createServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import {
  botStep,
  chooseRang,
  nextSeat,
  placeBid,
  playCard,
  reveal,
  startGame,
  viewFor,
  type BidValue,
  type GameState,
  type Result,
  type Seat,
} from '../src/game/rang.ts';
import { playThulla, startThulla, thullaBotStep, thullaViewFor, type ThullaState } from '../src/game/thulla.ts';

const PORT = Number(process.env.PORT ?? 3000);
const TURN_MS = 30_000; // auto-play for a human who doesn't move in time
const BOT_MS = 800;
const AFTER_TRICK_MS = 1_800; // let clients finish the pickup animation
const ROOM_GRACE_MS = 120_000; // keep a room with nobody online this long
const MAX_VOICE_BYTES = 600_000; // ~20 s of compressed speech, base64
const EMOJIS = new Set(['😂', '😎', '😡', '😭', '👏', '🔥', '🤔', '😱', '🙏', '👍', '🎉', '💩']);

type GameType = 'rang' | 'thulla';
type AnyGame = GameState | ThullaState;

interface Player {
  name: string;
  avatar: number;
  socketId: string | null; // null while disconnected (or always, for bots)
  bot: boolean;
}

interface Room {
  id: string;
  type: GameType;
  /** Public network of the creator; rooms made in Wi-Fi mode are listed to others on it. */
  network: string;
  wifi: boolean;
  players: Player[]; // index = seat
  game: AnyGame | null;
  timer: ReturnType<typeof setTimeout> | null;
  deadline: number | null;
}

const rooms = new Map<string, Room>();
const http = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  const commit = (process.env.RAILWAY_GIT_COMMIT_SHA ?? 'local').slice(0, 7);
  res.end(`Rang server OK - ${rooms.size} room(s) - build ${commit}`);
});
const io = new Server(http, { cors: { origin: '*' }, maxHttpBufferSize: 1_000_000 });

const isOnline = (p: Player) => !!p.socketId && io.sockets.sockets.has(p.socketId);

function broadcast(room: Room) {
  const players = room.players.map((p) => ({ name: p.name, avatar: p.avatar, connected: p.bot || isOnline(p), bot: p.bot || !isOnline(p) }));
  const turnMsLeft = room.deadline ? Math.max(0, room.deadline - Date.now()) : null;
  room.players.forEach((p, seat) => {
    if (!p.socketId) return;
    const g = room.game;
    io.to(p.socketId).emit('room', {
      roomId: room.id,
      gameType: room.type,
      seat,
      players,
      turnMsLeft,
      game: !g ? null : room.type === 'thulla' ? thullaViewFor(g as ThullaState, seat) : viewFor(g as GameState, seat as Seat),
    });
  });
}

/** Applies a move, then broadcasts and arms the timer for whoever acts next. */
function apply<G extends AnyGame>(room: Room, move: (g: G) => Result<G>): string | null {
  if (!room.game) return 'The game has not started.';
  const res = move(room.game as G);
  if (!res.ok) return res.error;
  room.game = res.value;
  schedule(room);
  broadcast(room);
  return null;
}

function autoMove(room: Room) {
  const g = room.game;
  if (!g || g.phase === 'finished') return;
  if (room.type === 'thulla') apply(room, thullaBotStep);
  else apply(room, botStep);
}

function schedule(room: Room) {
  if (room.timer) clearTimeout(room.timer);
  room.timer = null;
  room.deadline = null;
  const g = room.game;
  if (!g || g.phase === 'finished') return;
  const actor = room.players[g.turn];
  const pause = g.trick.length === 0 && g.lastTrick ? AFTER_TRICK_MS : 0;
  // A player who left is replaced by a bot until they rejoin with the same name.
  const human = !actor.bot && isOnline(actor);
  const ms = (human ? TURN_MS : BOT_MS) + pause;
  if (human) room.deadline = Date.now() + ms;
  room.timer = setTimeout(() => autoMove(room), ms);
}

/** Starts a fresh game of the room's type. Rang's deal rotates clockwise. */
function begin(room: Room) {
  const prev = room.game;
  if (room.type === 'thulla') room.game = startThulla(Math.random, 4);
  else room.game = startGame(Math.random, prev && 'dealer' in prev ? nextSeat(prev.dealer) : undefined);
  schedule(room);
}

const AVATAR_COUNT = 50;
const avatarOf = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n < AVATAR_COUNT ? n : fallback;
};

/**
 * Players on the same Wi-Fi share one public IPv4 address (or one IPv6 /64).
 * Behind Railway's proxy the client address is the first x-forwarded-for entry.
 */
function networkOf(socket: Socket): string {
  const fwd = socket.handshake.headers['x-forwarded-for'];
  const raw = String((Array.isArray(fwd) ? fwd[0] : fwd) ?? socket.handshake.address ?? '').split(',')[0].trim();
  const ip = raw.replace(/^::ffff:/, '');
  if (ip === '::1' || ip === '127.0.0.1') return 'local';
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
}

function newRoomId(): string {
  let id: string;
  do id = String(Math.floor(1000 + Math.random() * 9000));
  while (rooms.has(id));
  return id;
}

function cleanup(room: Room) {
  if (rooms.get(room.id) !== room || room.players.some((p) => !p.bot && isOnline(p))) return;
  if (room.timer) clearTimeout(room.timer);
  rooms.delete(room.id);
}

io.on('connection', (socket: Socket) => {
  let room: Room | null = null;
  const reject = (reason: string) => socket.emit('rejected', { reason });
  const mySeat = () => (room ? (room.players.findIndex((p) => p.socketId === socket.id) as Seat | -1) : -1);

  const enter = (roomId: string, rawName: unknown, type: GameType | null, rawAvatar: unknown, wifi = false) => {
    const name = String(rawName ?? '').trim().slice(0, 20);
    if (!name) return reject('Enter a name.');
    if (room) return reject('You are already in a room.');
    if (!/^\d{1,8}$/.test(roomId)) return reject('Room number must be 1–8 digits.');
    let r = rooms.get(roomId);
    if (!r) {
      rooms.set(roomId, (r = { id: roomId, type: type ?? 'rang', network: networkOf(socket), wifi, players: [], game: null, timer: null, deadline: null }));
    }
    const existing = r.players.find((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (isOnline(existing)) return reject('That name is taken in this room.');
      existing.socketId = socket.id; // reconnect / rejoin
      existing.avatar = avatarOf(rawAvatar, existing.avatar);
    } else {
      if (r.players.length >= 4) return reject(r.game ? 'Game in progress — rejoin with your original name.' : 'Room is full.');
      r.players.push({ name, avatar: avatarOf(rawAvatar), socketId: socket.id, bot: false });
    }
    room = r;
    socket.join(r.id);
    if (!r.game && r.players.length === 4) begin(r);
    else if (r.game) schedule(r); // a returning player gets a full turn timer again
    broadcast(r);
  };

  const gameType = (t: unknown): GameType => (t === 'thulla' ? 'thulla' : 'rang');
  type EnterArgs = { name: string; gameType?: GameType; avatar?: number; wifi?: boolean };
  socket.on('create', ({ name, gameType: t, avatar, wifi }: EnterArgs) => enter(newRoomId(), name, gameType(t), avatar, !!wifi));
  socket.on('join', ({ roomId, name, gameType: t, avatar }: EnterArgs & { roomId: string }) =>
    enter(String(roomId ?? '').trim(), name, t ? gameType(t) : null, avatar));

  // Rooms created in Wi-Fi mode by someone on the same network as this socket.
  socket.on('listRooms', (_: unknown, ack?: (rooms: object[]) => void) => {
    if (typeof ack !== 'function') return;
    const net = networkOf(socket);
    ack(
      [...rooms.values()]
        .filter((r) => r.wifi && r.network === net && r.players.some((p) => !p.bot && isOnline(p)))
        .map((r) => ({
          roomId: r.id,
          gameType: r.type,
          started: !!r.game,
          players: r.players.map((p) => ({ name: p.name, avatar: p.avatar, bot: p.bot })),
        })),
    );
  });

  socket.on('addBot', () => {
    if (!room || mySeat() === -1) return reject('Join a room first.');
    if (room.game || room.players.length >= 4) return reject('The table is full.');
    let n = 1;
    while (room.players.some((p) => p.name === `Bot ${n}`)) n++;
    room.players.push({ name: `Bot ${n}`, avatar: Math.floor(Math.random() * AVATAR_COUNT), socketId: null, bot: true });
    if (room.players.length === 4) begin(room);
    broadcast(room);
  });

  const act = (move: (g: GameState, seat: Seat) => Result<GameState>) => {
    if (!room) return reject('Join a room first.');
    if (room.type !== 'rang') return reject('That move is not part of Thulla.');
    const err = apply<GameState>(room, (g) => move(g, mySeat() as Seat));
    if (err) reject(err);
  };

  socket.on('bid', ({ bid }: { bid: BidValue }) => act((g, s) => placeBid(g, s, bid === 'pass' ? 'pass' : Number(bid))));
  socket.on('chooseRang', ({ cardId }: { cardId: string }) => act((g, s) => chooseRang(g, s, String(cardId))));
  socket.on('reveal', () => act(reveal));

  socket.on('playCard', ({ cardId }: { cardId: string }) => {
    if (!room) return reject('Join a room first.');
    if (room.type === 'thulla') {
      const err = apply<ThullaState>(room, (g) => playThulla(g, mySeat(), String(cardId)));
      if (err) reject(err);
    } else act((g, s) => playCard(g, s, String(cardId)));
  });

  socket.on('playAgain', () => {
    if (!room?.game || room.game.phase !== 'finished') return reject('The game is not over yet.');
    begin(room);
    broadcast(room);
  });

  // Any seated player can restart the current game with a fresh deal.
  socket.on('restart', () => {
    if (!room?.game || mySeat() === -1) return reject('The game has not started.');
    begin(room);
    broadcast(room);
    const who = room.players[mySeat()]?.name;
    io.to(room.id).emit('notice', { text: `${who} restarted the game.` });
  });

  // Quick emoji reactions shown above the sender's seat for everyone.
  socket.on('emoji', ({ emoji }: { emoji: string }) => {
    const seat = mySeat();
    if (!room || seat === -1 || !EMOJIS.has(emoji)) return;
    io.to(room.id).emit('emoji', { seat, emoji, id: `${Date.now()}-${seat}` });
  });

  // Push-to-talk: a short recorded clip relayed to the other players in the room.
  socket.on('voice', ({ data, mime }: { data: string; mime: string }) => {
    const seat = mySeat();
    if (!room || seat === -1 || typeof data !== 'string' || data.length > MAX_VOICE_BYTES) return;
    socket.to(room.id).emit('voice', { seat, data, mime: String(mime ?? 'audio/mp4').slice(0, 40), id: `${Date.now()}-${seat}` });
  });

  socket.on('disconnect', () => {
    if (!room) return;
    const seat = mySeat();
    if (seat === -1) return;
    if (!room.game) room.players.splice(seat, 1);
    else {
      room.players[seat].socketId = null;
      schedule(room); // shorten the absent player's timer
    }
    broadcast(room);
    const r = room;
    setTimeout(() => cleanup(r), ROOM_GRACE_MS); // allow time to reconnect before deleting an empty room
  });
});

http.listen(PORT, () => console.log(`Card server listening on :${PORT}`));
