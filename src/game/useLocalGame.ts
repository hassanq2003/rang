import { useCallback, useEffect, useRef, useState } from 'react';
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
} from './rang';
import { playThulla, startThulla, thullaBotStep, thullaViewFor, type ThullaState } from './thulla';

const BOT_MS = 800;
const AFTER_TRICK_MS = 1800;
const ME: Seat = 0;

export type GameType = 'rang' | 'thulla';
export interface Reaction {
  id: string;
  seat: number;
  emoji: string;
}
type AnyGame = GameState | ThullaState;

const fresh = (type: GameType, prev?: AnyGame): AnyGame =>
  type === 'thulla' ? startThulla(Math.random, 4) : startGame(Math.random, prev && 'dealer' in prev ? nextSeat(prev.dealer) : undefined);

/** Shows an emoji over a seat for a few seconds. */
export function useReactions() {
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const add = useCallback((r: Reaction) => {
    setReactions((list) => [...list.slice(-6), r]);
    setTimeout(() => setReactions((list) => list.filter((x) => x.id !== r.id)), 2600);
  }, []);
  return { reactions, add };
}

/** Offline game against 3 bots, run entirely on the device. Mirrors the server's room payload. */
export function useLocalGame(name: string, gameType: GameType = 'rang', avatar = 0) {
  const [game, setGame] = useState<AnyGame>(() => fresh(gameType));
  const [message, setMessage] = useState<string | null>(null);
  const { reactions, add } = useReactions();
  const seen = useRef(0);

  const apply = <G extends AnyGame>(move: (g: G) => Result<G>) =>
    setGame((g) => {
      const r = move(g as G);
      if (!r.ok) {
        setMessage(r.error);
        return g;
      }
      setMessage(null);
      return r.value;
    });

  // Bots act when it's their turn (bidding, hiding the rang, or playing).
  useEffect(() => {
    if (game.phase === 'finished' || game.turn === ME) return;
    const pause = game.trick.length === 0 && game.lastTrick ? AFTER_TRICK_MS : 0;
    const t = setTimeout(() => (gameType === 'thulla' ? apply(thullaBotStep) : apply(botStep)), BOT_MS + pause);
    return () => clearTimeout(t);
  }, [game, gameType]);

  // Bots react to big moments with an emoji.
  useEffect(() => {
    if (game.tricksPlayed === seen.current) return;
    seen.current = game.tricksPlayed;
    const last = game.lastTrick;
    if (!last) return;
    const id = `bot-${game.tricksPlayed}`;
    if ('outcome' in last && last.outcome === 'thulla') {
      if (last.thullaBy !== null && last.thullaBy !== ME && Math.random() < 0.6) setTimeout(() => add({ id, seat: last.thullaBy!, emoji: '😂' }), 900);
      else if (last.winner !== ME && Math.random() < 0.5) setTimeout(() => add({ id, seat: last.winner, emoji: '😭' }), 900);
    } else if ('collected' in last && last.collected && last.winner !== ME && Math.random() < 0.6) {
      setTimeout(() => add({ id, seat: last.winner, emoji: '😎' }), 900);
    }
  }, [game, add]);

  const emit = (event: string, payload: object = {}) => {
    const p = payload as { bid?: BidValue; cardId?: string; emoji?: string };
    if (event === 'emoji' && p.emoji) add({ id: `me-${Date.now()}`, seat: ME, emoji: p.emoji });
    else if (event === 'playAgain' || event === 'restart') {
      seen.current = 0;
      setMessage(null);
      setGame((g) => fresh(gameType, g));
    } else if (gameType === 'thulla') {
      if (event === 'playCard') apply<ThullaState>((g) => playThulla(g, ME, String(p.cardId)));
    } else if (event === 'bid') apply<GameState>((g) => placeBid(g, ME, p.bid === 'pass' ? 'pass' : Number(p.bid)));
    else if (event === 'chooseRang') apply<GameState>((g) => chooseRang(g, ME, String(p.cardId)));
    else if (event === 'reveal') apply<GameState>((g) => reveal(g, ME));
    else if (event === 'playCard') apply<GameState>((g) => playCard(g, ME, String(p.cardId)));
  };

  const room = {
    roomId: 'vs AI',
    gameType,
    seat: ME,
    players: [name || 'You', 'Bot West', gameType === 'thulla' ? 'Bot North' : 'Bot Partner', 'Bot East'].map((n, i) => ({ name: n, avatar: [avatar, 41, 27, 3][i], connected: true, bot: i > 0 })),
    game: gameType === 'thulla' ? thullaViewFor(game as ThullaState, ME) : viewFor(game as GameState, ME),
    turnMsLeft: null,
    deadlineAt: null,
  };
  return { room, message, emit, reactions };
}
