import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CARDS } from '../../cards';
import { SUITS, rankLabel, teamOf, type Card, type PlayerView, type Seat, type Suit } from '../game/rang';
import { playSound, useGameSounds } from '../game/sounds';
import type { ThullaView } from '../game/thulla';
import { useReactions, type GameType, type Reaction } from '../game/useLocalGame';
import { usePushToTalk, useVoicePlayback, type TalkState, type VoiceClip } from '../game/voice';
import { ThemedBackground, themed } from '../theme';
import { Avatar, Confetti, FxTable, SwipeCard } from '../components/fx';
import { ScrollView as GHScrollView } from 'react-native-gesture-handler';
import { recordFrom, recordThulla, saveGame, type GameMode } from '../game/history';

interface RoomPayload {
  roomId: string;
  gameType?: GameType;
  seat: Seat;
  players: { name: string; connected: boolean; bot: boolean; avatar?: number }[];
  game: PlayerView | ThullaView | null;
  turnMsLeft: number | null;
  /** Local clock time when the current turn auto-plays (computed on receipt). */
  deadlineAt?: number | null;
}

const SUIT_SYMBOL: Record<Suit, string> = { hearts: '♥', diamonds: '♦', clubs: '♣', spades: '♠' };
const RANK_FILE: Record<number, string> = { 11: 'jack', 12: 'queen', 13: 'king', 14: 'ace' };
const IMAGE_BY_ID = new Map(CARDS.map((c) => [c.id, c.image]));
const imageFor = (card: Card) => IMAGE_BY_ID.get(`${RANK_FILE[card.rank] ?? card.rank}_of_${card.suit}`);

const LOCAL_PC_IP = '192.168.1.15';
/** Set at build time (eas.json / .env) to the hosted server, e.g. https://rang-server-production.up.railway.app */
const ONLINE_URL = process.env.EXPO_PUBLIC_SERVER_URL ?? '';
const DEFAULT_URL = ONLINE_URL || (Platform.OS === 'web' ? 'http://localhost:3000' : `http://${LOCAL_PC_IP}:3000`);

const useNativeDriver = Platform.OS !== 'web';
const CW = 54;
const CH = 78;
/** How long a finished round stays on the table before the cards fly to a pile. */
const HOLD_MS = 1000;
const FLY_MS = 480;

export const ONLINE_SERVER_URL = DEFAULT_URL;
export const LAN_SERVER_URL = Platform.OS === 'web' ? 'http://localhost:3000' : `http://${LOCAL_PC_IP}:3000`;

/** Create/join a room on a server: online (hosted) or local (a PC on the same Wi-Fi). */
interface LanRoom {
  roomId: string;
  gameType: GameType;
  started: boolean;
  players: { name: string; avatar?: number; bot: boolean }[];
}

/** Asks the server every few seconds for rooms created on the same Wi-Fi. */
function useWifiRooms(url: string, enabled: boolean) {
  const [list, setList] = useState<LanRoom[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const s = io(url, { transports: ['websocket', 'polling'], timeout: 40000 });
    const ask = () => s.connected && s.emit('listRooms', {}, (rooms: LanRoom[]) => { setList(rooms); setError(null); });
    s.on('connect', ask);
    s.on('connect_error', () => setError('Looking for the game server… (a sleeping free server can take ~30s)'));
    const iv = setInterval(ask, 3000);
    return () => {
      clearInterval(iv);
      s.disconnect();
    };
  }, [url, enabled]);
  return { list, error };
}

export function NetworkPlay({ initialUrl, editableUrl, title, onBack, defaultName = '', mode, gameType = 'rang', avatar = 0, wifi = false }: { initialUrl: string; editableUrl: boolean; title: string; onBack: () => void; defaultName?: string; mode: GameMode; gameType?: GameType; avatar?: number; wifi?: boolean }) {
  const [serverUrl, setServerUrl] = useState(initialUrl);
  const [roomId, setRoomId] = useState('');
  const [name, setName] = useState(defaultName);
  const [room, setRoom] = useState<RoomPayload | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [lastRoom, setLastRoom] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  /** Room we are in, so an automatic reconnect rejoins the same seat. */
  const roomIdRef = useRef<string | null>(null);
  const lan = useWifiRooms(serverUrl, wifi && !room);
  const { reactions, add: addReaction } = useReactions();
  const playback = useVoicePlayback();
  const talk = usePushToTalk(useCallback((clip: { data: string; mime: string }) => void socketRef.current?.emit('voice', clip), []));

  useEffect(() => () => void socketRef.current?.disconnect(), []);

  const connect = (mode: 'join' | 'create', id: string = roomId) => {
    if (!name.trim()) return setMessage('Enter your name.');
    if (mode === 'join' && !id.trim()) return setMessage('Enter a room number, or create a room.');
    socketRef.current?.disconnect();
    roomIdRef.current = mode === 'join' ? id.trim() : null;
    setMessage('Connecting to server… (a sleeping free server can take ~30s)');
    const s = io(serverUrl, { transports: ['websocket', 'polling'], timeout: 40000, reconnectionDelayMax: 4000 });
    socketRef.current = s;
    s.on('connect', () => {
      setOnline(true);
      setMessage(null);
      if (roomIdRef.current) s.emit('join', { roomId: roomIdRef.current, name, avatar });
      else s.emit('create', { name, gameType, avatar, wifi });
    });
    s.on('disconnect', () => setOnline(false));
    s.on('connect_error', () => {
      setOnline(false);
      setMessage(`Can't reach server at ${serverUrl}. Retrying…`);
    });
    s.on('room', (payload: RoomPayload) => {
      roomIdRef.current = payload.roomId;
      setRoom({ ...payload, deadlineAt: payload.turnMsLeft === null ? null : Date.now() + payload.turnMsLeft });
      setMessage(null);
    });
    s.on('rejected', ({ reason }: { reason: string }) => setMessage(reason));
    s.on('notice', ({ text }: { text: string }) => setMessage(text));
    s.on('emoji', (r: Reaction) => addReaction(r));
    s.on('voice', (clip: VoiceClip) => playback.play(clip));
  };

  const emit = (event: string, payload: object) => socketRef.current?.emit(event, payload);

  const leave = () => {
    socketRef.current?.disconnect();
    socketRef.current = null;
    setLastRoom(roomIdRef.current);
    roomIdRef.current = null;
    setRoom(null);
    setMessage(null);
  };

  if (!room) {
    return (
      <ThemedBackground dim={0.72} blur={2}>
      <SafeAreaView style={styles.flex}>
        <View style={[styles.joinBox, themed.panel, styles.formPanel]}>
          <Pressable onPress={onBack}><Text style={styles.backLink}>← Back</Text></Pressable>
          <Text style={styles.title}>{title}</Text>
          {editableUrl && (
            <>
              <Text style={styles.small}>Server running on a PC on this Wi-Fi (npm run server). Enter the PC&apos;s IP.</Text>
              <TextInput style={styles.input} value={serverUrl} onChangeText={setServerUrl} placeholder="http://192.168.x.x:3000" placeholderTextColor="#a8907f" autoCapitalize="none" />
            </>
          )}
          <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Your name" placeholderTextColor="#a8907f" />
          <Pressable style={styles.button} onPress={() => connect('create')}>
            <Text style={styles.buttonText}>{wifi ? 'Create room on this Wi-Fi' : 'Create new room'}</Text>
          </Pressable>
          {wifi ? (
            <>
              <Text style={styles.or}>— rooms on this Wi-Fi —</Text>
              {lan.list === null ? (
                <Text style={styles.small}>{lan.error ?? 'Searching…'}</Text>
              ) : lan.list.length === 0 ? (
                <Text style={styles.small}>No rooms yet. Create one, and friends on this Wi-Fi will see it here.</Text>
              ) : (
                <View style={styles.lanListInner}>
                  {lan.list.slice(0, 6).map((r) => (
                    <Pressable key={r.roomId} style={({ pressed }) => [styles.lanRoom, pressed && styles.lanPressed]} onPress={() => connect('join', r.roomId)} accessibilityLabel={`Join room ${r.roomId}`}>
                      <View style={styles.lanAvatars}>
                        {r.players.map((p, i) => <View key={i} style={i ? styles.lanOverlap : null}><Avatar id={p.avatar} size={30} /></View>)}
                      </View>
                      <View style={styles.flex}>
                        <Text style={styles.lanTitle}>{r.gameType === 'thulla' ? '♠ Thulla' : '♥ Rang'} · Room {r.roomId}</Text>
                        <Text style={styles.small} numberOfLines={1}>{r.players.map((p) => p.name).join(', ')} · {r.started ? 'playing' : `${r.players.length}/4 waiting`}</Text>
                      </View>
                      <Text style={styles.lanJoin}>Join ›</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </>
          ) : (
            <>
              <Text style={styles.or}>— or join a friend —</Text>
              <TextInput style={styles.input} value={roomId} onChangeText={setRoomId} placeholder="Room number" placeholderTextColor="#a8907f" keyboardType="number-pad" />
              <Pressable style={[styles.button, styles.buttonAlt]} onPress={() => connect('join')}>
                <Text style={[styles.buttonText, styles.buttonAltText]}>Join room</Text>
              </Pressable>
            </>
          )}
          {lastRoom && (
            <Pressable style={[styles.button, styles.buttonAlt]} onPress={() => connect('join', lastRoom)}>
              <Text style={[styles.buttonText, styles.buttonAltText]}>↩ Rejoin room {lastRoom}</Text>
            </Pressable>
          )}
          {message && <Text style={styles.error}>{message}</Text>}
        </View>
      </SafeAreaView>
      </ThemedBackground>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      {!online && <Text style={styles.offline}>Connection lost — reconnecting…</Text>}
      <Game room={room} message={message} emit={emit} onLeave={leave} mode={mode} reactions={reactions} voice={{ ...talk, speaking: playback.speaking }} />
    </SafeAreaView>
  );
}

// ------------------------------------------------------------ animation bits

type Pt = { x: number; y: number };
type Side = 'bottom' | 'left' | 'top' | 'right';
const SIDES: Side[] = ['bottom', 'left', 'top', 'right'];
const TILT: Record<Side, number> = { bottom: -3, left: 7, top: 4, right: -8 };
const topLeft = (p: Pt): Pt => ({ x: p.x - CW / 2, y: p.y - CH / 2 });

/** Returns `value`, but only after it has been stable for `ms`. */
function useDelayed<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function CardBackView({ w, h }: { w: number; h: number }) {
  return (
    <View style={[styles.back, { width: w, height: h }]}>
      <View style={styles.backInner}>
        <Text style={[styles.backSymbol, { fontSize: Math.max(10, w / 3) }]}>♦</Text>
      </View>
    </View>
  );
}

interface MoveProps {
  card: Card | null; // null = face down
  from: Pt;
  to: Pt;
  delay?: number;
  hold?: number;
  dest?: Pt;
  tilt?: number;
  highlight?: boolean;
}

/** A card that springs from `from` to `to`, optionally waits, then flies to `dest` and fades out. */
function MovingCard({ card, from, to, delay = 0, hold = 0, dest, tilt = 0, highlight }: MoveProps) {
  const [pos] = useState(() => new Animated.ValueXY(from));
  const [enter] = useState(() => new Animated.Value(from.x === to.x && from.y === to.y ? 1 : 0));
  const [leave] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const steps: Animated.CompositeAnimation[] = [
      Animated.delay(delay),
      Animated.parallel([
        Animated.spring(pos, { toValue: to, friction: 7, tension: 70, useNativeDriver }),
        Animated.timing(enter, { toValue: 1, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver }),
      ]),
    ];
    if (dest) {
      steps.push(
        Animated.delay(hold),
        Animated.parallel([
          Animated.timing(pos, { toValue: dest, duration: FLY_MS, easing: Easing.in(Easing.cubic), useNativeDriver }),
          Animated.timing(leave, { toValue: 1, duration: FLY_MS, useNativeDriver }),
        ]),
      );
    }
    const anim = Animated.sequence(steps);
    anim.start();
    return () => anim.stop();
    // Runs once per mount: each card instance animates a single journey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scale = Animated.multiply(
    enter.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }),
    leave.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }),
  );
  const rotate = Animated.add(enter, leave).interpolate({
    inputRange: [0, 1, 2],
    outputRange: [`${tilt * 4}deg`, `${tilt}deg`, `${tilt * 10}deg`],
  });
  const opacity = leave.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 1, 0] });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.moving,
        highlight && styles.winnerGlow,
        { opacity, transform: [{ translateX: pos.x }, { translateY: pos.y }, { rotate }, { scale }] },
      ]}
    >
      {card ? <Image source={imageFor(card)} style={styles.tableCard} resizeMode="contain" /> : <CardBackView w={CW} h={CH} />}
    </Animated.View>
  );
}

/** A face-down pile whose height grows with the number of tricks; no numbers unless revealed. */
function PileStack({ count, w, h, label, reveal }: { count: number | null; w: number; h: number; label?: string; reveal?: boolean }) {
  const [bump] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!count) return;
    Animated.sequence([
      Animated.timing(bump, { toValue: 1.18, duration: 130, useNativeDriver }),
      Animated.spring(bump, { toValue: 1, friction: 4, useNativeDriver }),
    ]).start();
  }, [count, bump]);
  const layers = count === null ? 1 : Math.min(Math.ceil(count / 4), 7);
  return (
    <View style={styles.pile}>
      <Animated.View style={{ width: w + 8, height: h + 12, transform: [{ scale: bump }] }}>
        {count === 0 ? (
          <View style={[styles.emptyPile, { width: w, height: h, top: 10 }]} />
        ) : (
          Array.from({ length: layers }, (_, i) => (
            <View key={i} style={{ position: 'absolute', left: i, top: 10 - i * 1.6 }}>
              <CardBackView w={w} h={h} />
            </View>
          ))
        )}
        {count === null && <Text style={styles.qmark}>?</Text>}
      </Animated.View>
      {label && <Text style={styles.pileLabel}>{label}</Text>}
      {reveal && count !== null && <Text style={styles.pileCount}>{count}</Text>}
    </View>
  );
}

function TurnPulse() {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 650, useNativeDriver }),
        Animated.timing(v, { toValue: 0, duration: 650, useNativeDriver }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <Animated.View
      style={[
        styles.pulse,
        {
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.35] }) }],
        },
      ]}
    />
  );
}

/** Springs in on mount; used for banners, badges and toasts. */
function PopIn({ children, delay = 0, style, fadeAfter }: { children: React.ReactNode; delay?: number; style?: object; fadeAfter?: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const steps: Animated.CompositeAnimation[] = [Animated.delay(delay), Animated.spring(v, { toValue: 1, friction: 5, tension: 80, useNativeDriver })];
    if (fadeAfter) steps.push(Animated.delay(fadeAfter), Animated.timing(v, { toValue: 0, duration: 300, useNativeDriver }));
    const a = Animated.sequence(steps);
    a.start();
    return () => a.stop();
  }, [v, delay, fadeAfter]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}>
      {children}
    </Animated.View>
  );
}

function ShakeText({ text }: { text: string }) {
  const [x] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.sequence(
      [10, -10, 7, -7, 3, 0].map((toValue) => Animated.timing(x, { toValue, duration: 50, useNativeDriver })),
    ).start();
  }, [x]);
  return <Animated.Text style={[styles.error, { transform: [{ translateX: x }] }]}>{text}</Animated.Text>;
}

/** While Rang is being chosen: the chooser's 5 cards fan and bob, and the suits cycle in the middle. */
function ChoosingAnim({ at, center, label }: { at: Pt; center: Pt; label: string }) {
  const [t] = useState(() => new Animated.Value(0));
  const [fan] = useState(() => new Animated.Value(0));
  const [suitIdx, setSuitIdx] = useState(0);
  useEffect(() => {
    Animated.spring(fan, { toValue: 1, friction: 6, useNativeDriver }).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver }),
        Animated.timing(t, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver }),
      ]),
    );
    loop.start();
    const iv = setInterval(() => setSuitIdx((i) => (i + 1) % 4), 450);
    return () => {
      loop.stop();
      clearInterval(iv);
    };
  }, [t, fan]);
  const suit = SUITS[suitIdx];
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Animated.View
          key={i}
          style={[
            styles.moving,
            {
              transform: [
                { translateX: at.x - CW / 2 + (i - 2) * 9 },
                { translateY: Animated.add(at.y - CH / 2, t.interpolate({ inputRange: [0, 1], outputRange: [0, i % 2 ? -6 : -2] })) },
                { rotate: fan.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${(i - 2) * 12}deg`] }) },
                { scale: 0.8 },
              ],
            },
          ]}
        >
          <CardBackView w={CW} h={CH} />
        </Animated.View>
      ))}
      <Animated.View
        style={[
          styles.choosingBadge,
          {
            left: center.x - 34,
            top: center.y - 34,
            transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.12] }) }],
            opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }),
          },
        ]}
      >
        <Text style={[styles.choosingSuit, (suit === 'hearts' || suit === 'diamonds') && styles.red]}>{SUIT_SYMBOL[suit]}</Text>
      </Animated.View>
      <Text style={[styles.choosingText, { top: center.y + 42 }]}>{label}</Text>
    </View>
  );
}

/** Tap once to arm, tap again within 3s to restart with a fresh deal. */
function RestartButton({ onRestart }: { onRestart: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <Pressable
      onPress={() => {
        if (armed) {
          setArmed(false);
          onRestart();
        } else setArmed(true);
      }}
    >
      <Text style={[styles.restart, armed && styles.restartArmed]}>{armed ? 'Tap to confirm' : '↻ Restart'}</Text>
    </Pressable>
  );
}

/** Seconds until the server auto-plays the current turn; turns red for the last 10s. */
function Countdown({ at }: { at: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const secs = Math.max(0, Math.ceil((at - now) / 1000));
  return <Text style={[styles.countdown, secs <= 10 && styles.countdownLow]}>⏱ {secs}s</Text>;
}

// ------------------------------------------------------------------- game

type Emit = (event: string, payload: object) => void;

// ------------------------------------------------------- emojis and voice

const EMOJIS = ['😂', '😎', '😡', '😭', '👏', '🔥', '🤔', '😱', '🙏', '👍', '🎉', '💩'];

export interface VoiceControls {
  state: TalkState;
  start: () => void;
  stop: () => void;
  speaking: number | null;
}

interface GameProps {
  room: RoomPayload;
  message: string | null;
  emit: Emit;
  onLeave: () => void;
  mode: GameMode;
  reactions?: Reaction[];
  voice?: VoiceControls;
}

const REACTION_AT: Record<Side, object> = {
  bottom: { bottom: 44, left: 0, right: 0, alignItems: 'center' },
  top: { top: 44, left: 0, right: 0, alignItems: 'center' },
  left: { left: 10, top: '24%' },
  right: { right: 10, top: '24%' },
};

/** An emoji that pops up over a seat, floats upward and fades. */
function FloatEmoji({ emoji }: { emoji: string }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.timing(v, { toValue: 1, duration: 2400, easing: Easing.out(Easing.quad), useNativeDriver });
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <Animated.Text
      style={[
        styles.floatEmoji,
        {
          opacity: v.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 1, 0] }),
          transform: [
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, -46] }) },
            { scale: v.interpolate({ inputRange: [0, 0.15, 0.3, 1], outputRange: [0.3, 1.5, 1.1, 1] }) },
          ],
        },
      ]}
    >
      {emoji}
    </Animated.Text>
  );
}

/** Emoji reactions and the "speaking" badge, positioned at each player's seat. */
function ReactionLayer({ reactions = [], speaking, sideOf }: { reactions?: Reaction[]; speaking: number | null; sideOf: (s: Seat) => Side }) {
  return (
    <>
      {SIDES.map((side) => {
        const here = reactions.filter((r) => sideOf(r.seat as Seat) === side);
        const talking = speaking !== null && sideOf(speaking as Seat) === side;
        if (!here.length && !talking) return null;
        return (
          <View key={side} pointerEvents="none" style={[styles.reactionSpot, REACTION_AT[side]]}>
            {talking && <PopIn style={styles.speaking}><Text style={styles.speakingText}>🔊 talking</Text></PopIn>}
            {here.map((r) => <FloatEmoji key={r.id} emoji={r.emoji} />)}
          </View>
        );
      })}
    </>
  );
}

/** Emoji picker plus the hold-to-talk mic (online and local rooms only). */
function TableTools({ emit, voice }: { emit: Emit; voice?: VoiceControls }) {
  const [open, setOpen] = useState(false);
  const talkLabel = !voice ? '' : voice.state === 'recording' ? '🔴 Release to send' : voice.state === 'sending' ? 'Sending…' : voice.state === 'denied' ? '🎤 Mic blocked — tap to retry' : '🎤 Hold to talk';
  return (
    <View>
      {open && (
        <ScrollView horizontal contentContainerStyle={styles.emojiRow} keyboardShouldPersistTaps="handled">
          {EMOJIS.map((e) => (
            <Pressable key={e} style={styles.emojiButton} onPress={() => { emit('emoji', { emoji: e }); setOpen(false); }} accessibilityLabel={`Send ${e}`}>
              <Text style={styles.emojiText}>{e}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={styles.toolRow}>
        <Pressable style={[styles.toolButton, open && styles.toolOn]} onPress={() => setOpen((o) => !o)} accessibilityLabel="Emoji reactions">
          <Text style={styles.toolText}>{open ? '✕' : '😀'}</Text>
        </Pressable>
        {voice && (
          <Pressable
            style={[styles.toolButton, styles.talkButton, voice.state === 'recording' && styles.talkOn]}
            onPressIn={voice.start}
            onPressOut={voice.stop}
            accessibilityLabel="Hold to talk"
          >
            <Text style={styles.toolText}>{talkLabel}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function Game(props: GameProps) {
  if (props.room.gameType === 'thulla' && props.room.game) return <ThullaGame {...props} game={props.room.game as ThullaView} />;
  return <RangGame {...props} />;
}

// ------------------------------------------------------------------ thulla

function ThullaGame({ room, message, emit, onLeave, mode, reactions, voice, game }: GameProps & { game: ThullaView }) {
  const { seat, players } = room;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });
  const nameOf = (s: number) => players[s]?.name ?? `Seat ${s + 1}`;
  const sideOf = (s: Seat): Side => SIDES[(s - seat + 4) % 4];
  const seatAt = (side: Side) => ((seat + SIDES.indexOf(side)) % 4) as Seat;
  const sortedHand = useMemo(() => [...game.hand].sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || b.rank - a.rank), [game]);

  const collecting = game.trick.length === 0 && !!game.lastTrick;
  const countsKey = JSON.stringify([game.handCounts, game.discarded]);
  const shown = JSON.parse(useDelayed(countsKey, collecting ? HOLD_MS + FLY_MS + 300 : 0)) as [number[], number];

  // Sounds and history.
  const prev = useRef<ThullaView | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = game;
    if (!p) return;
    if (game.trick.length > p.trick.length) playSound('play');
    if (game.tricksPlayed > p.tricksPlayed) {
      playSound('play');
      playSound(game.lastTrick?.outcome === 'thulla' ? 'bank' : 'collect', HOLD_MS);
    }
    if (game.phase === 'playing' && game.turn === seat && (p.turn !== seat || p.tricksPlayed !== game.tricksPlayed)) {
      playSound('turn', game.trick.length === 0 && game.tricksPlayed > 0 ? HOLD_MS + 500 : 150);
    }
    if (game.phase === 'finished' && p.phase !== 'finished' && game.result) {
      playSound(game.result.loser === seat ? 'lose' : 'win', HOLD_MS + 600);
      const rec = recordThulla(game, seat, players.map((x) => x.name), mode, room.roomId);
      if (rec) saveGame(rec).catch((e) => console.warn('History save failed', e));
    }
  }, [game, seat, players, mode, room.roomId]);
  useEffect(() => {
    if (message) playSound('error');
  }, [message]);

  const { w: W, h: H } = size;
  const cx = W / 2;
  const cy = H / 2;
  const slot: Record<Side, Pt> = { bottom: { x: cx, y: cy + 52 }, top: { x: cx, y: cy - 52 }, left: { x: cx - 60, y: cy }, right: { x: cx + 60, y: cy } };
  const entry: Record<Side, Pt> = { bottom: { x: cx, y: H + 60 }, top: { x: cx, y: -40 }, left: { x: -40, y: cy }, right: { x: W + 40, y: cy } };
  const seatPt: Record<Side, Pt> = { bottom: { x: cx, y: H - 20 }, top: { x: cx, y: 24 }, left: { x: 30, y: cy - 40 }, right: { x: W - 30, y: cy - 40 } };
  const discardPt: Pt = { x: 34, y: 46 };

  const finished = game.phase === 'finished' && !!game.result;
  const last = game.lastTrick;
  const myTurn = game.phase === 'playing' && game.turn === seat;
  const place = (s: number) => game.finishOrder.indexOf(s) + 1;
  const picksUp = (s: number) => (s === seat ? 'You pick up' : `${nameOf(s)} picks up`);
  const celebrate = useDelayed(finished && game.result?.loser !== seat, HOLD_MS + FLY_MS);

  const seatLabel = (side: Side) => {
    const s = seatAt(side);
    const active = game.turn === s && game.phase === 'playing';
    const safe = place(s) > 0;
    return (
      <View key={side} style={[styles.seatLabel, styles[`label_${side}`]]} pointerEvents="none">
        <View style={styles.nameRow}>
          {active && <TurnPulse />}
          <Avatar id={players[s]?.avatar} size={22} />
          <Text style={[styles.seatName, s === seat && styles.allyName, active && styles.activeSeat]}>
            {nameOf(s)}{s === seat ? ' (you)' : ''}{!players[s]?.connected ? ' 🤖 (away)' : ''}
          </Text>
        </View>
        {safe ? (
          <PopIn key={`safe-${s}`} style={styles.bidBubble}><Text style={styles.bidBubbleText}>✓ Safe #{place(s)}</Text></PopIn>
        ) : (
          <Text style={styles.small}>{shown[0][s]} card{shown[0][s] === 1 ? '' : 's'}</Text>
        )}
      </View>
    );
  };

  let status: string;
  if (finished) status = 'Game over';
  else if (myTurn && game.firstTrick && game.trick.length === 0) status = 'You have the Ace of Spades — lead it to start.';
  else if (myTurn && game.trick.length && !sortedHand.some((c) => c.suit === game.trick[0].card.suit))
    status = game.firstTrick ? "No spades — discard any card (no thulla on the first trick)." : "You can't follow suit — throw any card for a THULLA!";
  else if (myTurn) status = game.trick.length ? 'Your turn — follow suit.' : 'Your turn — lead any card.';
  else status = place(seat) > 0 ? `You're safe! Waiting for ${nameOf(game.turn)}…` : `Waiting for ${nameOf(game.turn)}…`;
  if (collecting && last && !finished) {
    status = last.outcome === 'thulla'
      ? `THULLA by ${last.thullaBy === seat ? 'you' : nameOf(last.thullaBy!)}! ${picksUp(last.winner)} ${last.plays.length} cards. ${status}`
      : `Trick discarded — ${nameOf(last.winner)} was highest. ${status}`;
  }

  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <Text style={styles.headerText}>Room {room.roomId}</Text>
        <View style={styles.rangBadge}><Text style={styles.rangBadgeText}>♠ Thulla</Text></View>
        <View style={styles.headerActions}>
          <RestartButton onRestart={() => emit('restart', {})} />
          <Pressable onPress={onLeave} hitSlop={8}><Text style={styles.leave}>Leave</Text></Pressable>
        </View>
      </View>
      <View style={styles.teams}>
        <Text style={styles.teamText}>Everyone for themselves · empty your hand · last one holding cards loses</Text>
      </View>

      <FxTable style={styles.table} onLayout={onLayout} glow={myTurn} shakeKey={last?.outcome === 'thulla' ? game.tricksPlayed : null}>
        {W > 0 && (
          <>
            {SIDES.map(seatLabel)}
            <View style={[styles.teamPile, { left: 6, top: 6 }]} pointerEvents="none">
              <PileStack count={shown[1]} w={30} h={42} label={`Out · ${shown[1]}`} />
            </View>

            {game.trick.map(({ seat: s, card }) => (
              <MovingCard key={card.id} card={card} from={topLeft(entry[sideOf(s as Seat)])} to={topLeft(slot[sideOf(s as Seat)])} tilt={TILT[sideOf(s as Seat)]} />
            ))}

            {collecting && last && (
              <>
                {last.plays.map(({ seat: s, card }, i) => {
                  const side = sideOf(s as Seat);
                  const dest = last.outcome === 'thulla' ? seatPt[sideOf(last.winner as Seat)] : discardPt;
                  return (
                    <MovingCard
                      key={`${game.tricksPlayed}-${card.id}`}
                      card={card}
                      from={topLeft(i === last.plays.length - 1 ? entry[side] : slot[side])}
                      to={topLeft(slot[side])}
                      hold={HOLD_MS}
                      dest={topLeft(dest)}
                      tilt={TILT[side]}
                      highlight={s === (last.outcome === 'thulla' ? last.thullaBy : last.winner)}
                    />
                  );
                })}
                {last.outcome === 'thulla' && (
                  <PopIn key={`thulla-${game.tricksPlayed}`} delay={250} fadeAfter={1500} style={[styles.reveal, styles.thullaBurst, { left: cx - 70, top: cy - 70 }]}>
                    <Text style={styles.thullaWord}>THULLA!</Text>
                    <Text style={styles.revealBy}>{picksUp(last.winner)}</Text>
                  </PopIn>
                )}
              </>
            )}
            <ReactionLayer reactions={reactions} speaking={voice?.speaking ?? null} sideOf={sideOf} />
          </>
        )}

        {finished && game.result && (
          <PopIn delay={HOLD_MS + FLY_MS} style={styles.resultCard}>
            <Text style={styles.resultTitle}>
              {game.result.loser === seat ? '😵 You are the Thulla!' : game.result.finishOrder[0] === seat ? '🏆 First out — you win!' : `✓ You're safe (#${place(seat)})`}
            </Text>
            {game.result.finishOrder.map((s, i) => (
              <Text key={s} style={styles.resultLine}>{i + 1}. {nameOf(s)}{s === seat ? ' (you)' : ''}</Text>
            ))}
            {game.result.loser !== null && <Text style={styles.resultLine}>😵 {nameOf(game.result.loser)} — Thulla</Text>}
            <Pressable style={[styles.button, styles.smallButton]} onPress={() => emit('playAgain', {})}>
              <Text style={styles.buttonText}>Play again</Text>
            </Pressable>
          </PopIn>
        )}
      </FxTable>
      {celebrate && <Confetti />}

      <View style={styles.statusRow}>
        <Text style={styles.status}>{status}</Text>
        {room.deadlineAt && !finished && <Countdown key={room.deadlineAt} at={room.deadlineAt} />}
      </View>
      {message && <ShakeText key={message} text={message} />}
      <TableTools emit={emit} voice={voice} />

      <GHScrollView horizontal style={styles.handScroll} contentContainerStyle={styles.hand} showsHorizontalScrollIndicator={false}>
        {sortedHand.map((card, i) => (
          <SwipeCard key={card.id} image={imageFor(card)} label={`${rankLabel(card.rank)} of ${card.suit}`} index={i} myTurn={myTurn} legal={game.legalCardIds.includes(card.id)} onPlay={() => emit('playCard', { cardId: card.id })} />
        ))}
      </GHScrollView>
    </View>
  );
}

function RangGame({ room, message, emit, onLeave, mode, reactions, voice }: GameProps) {
  const { seat, players } = room;
  const game = room.game as PlayerView | null;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  const nameOf = (s: number) => players[s]?.name ?? `Seat ${s + 1}`;
  const myTeam = teamOf(seat);
  const sideOf = (s: Seat): Side => SIDES[(s - seat + 4) % 4];
  const seatAt = (side: Side) => ((seat + SIDES.indexOf(side)) % 4) as Seat;

  const sortedHand = useMemo(
    () => (game ? [...game.hand].sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || b.rank - a.rank) : []),
    [game],
  );

  // Trick counts update only after the flying cards land.
  const collecting = !!game && game.trick.length === 0 && !!game.lastTrick && (game.phase === 'playing' || game.phase === 'finished');
  const pileKey = JSON.stringify(game ? [game.teamTricks, game.pot] : null);
  const shownPiles = JSON.parse(useDelayed(pileKey, collecting ? HOLD_MS + FLY_MS + 300 : 0)) as [[number, number], number] | null;
  useGameSounds(game, seat, message, HOLD_MS);
  const celebrate = useDelayed(!!game && game.phase === 'finished' && game.result?.winner === myTeam, HOLD_MS + FLY_MS);

  // Save to history once, when this client sees the game change to finished.
  const prevPhase = useRef(game?.phase);
  useEffect(() => {
    const was = prevPhase.current;
    prevPhase.current = game?.phase;
    if (!game || game.phase !== 'finished' || !was || was === 'finished') return;
    const rec = recordFrom(game, seat, players.map((p) => p.name), mode, room.roomId);
    if (rec) saveGame(rec).catch((e) => console.warn('History save failed', e));
  }, [game, seat, players, mode, room.roomId]);

  const isRed = (s: Suit) => s === 'hearts' || s === 'diamonds';
  const header = (
    <View style={styles.header}>
      <Text style={styles.headerText}>Room {room.roomId}</Text>
      {game && game.bid !== null && (
        <PopIn key={`rang-${game.revealed}-${game.rang}`} style={styles.rangBadge}>
          <Text style={[styles.rangBadgeText, game.rang && isRed(game.rang) && styles.red]}>
            {game.rang ? `Rang ${SUIT_SYMBOL[game.rang]}${game.revealed ? '' : ' (hidden)'}  ·  ` : game.hasHiddenCard ? 'Rang 🂠 hidden  ·  ' : ''}
            {`Bid ${game.bid}`}
          </Text>
        </PopIn>
      )}
      <View style={styles.headerActions}>
        {game && <RestartButton onRestart={() => emit('restart', {})} />}
        <Pressable onPress={onLeave} hitSlop={8}><Text style={styles.leave}>Leave</Text></Pressable>
      </View>
    </View>
  );

  if (!game) {
    return (
      <ThemedBackground dim={0.75} blur={2}>
        {header}
        <View style={styles.center}>
          <Text style={styles.small}>{room.gameType === 'thulla' ? '♠ Thulla' : '♥ Rang'} · Room number — share it with friends</Text>
          <PopIn><Text style={styles.roomCode}>{room.roomId}</Text></PopIn>
          <Text style={styles.status}>Waiting for players ({players.length}/4)</Text>
          {players.map((p, i) => (
            <PopIn key={p.name} delay={i * 80} style={styles.lobbyRow}>
              <Avatar id={p.avatar} size={28} />
              <Text style={styles.playerLine}>
                Seat {i + 1}: {p.bot ? '🤖 ' : ''}{p.name}{i === seat ? ' (you)' : ''} · Team {i % 2 === 0 ? 'A' : 'B'}
              </Text>
            </PopIn>
          ))}
          <Pressable style={[styles.button, styles.smallButton]} onPress={() => emit('addBot', {})}>
            <Text style={styles.buttonText}>🤖 Add bot</Text>
          </Pressable>
          {message && <ShakeText key={message} text={message} />}
        </View>
      </ThemedBackground>
    );
  }

  // Geometry on the felt.
  const { w: W, h: H } = size;
  const cx = W / 2;
  const cy = H / 2;
  const slot: Record<Side, Pt> = {
    bottom: { x: cx, y: cy + 52 },
    top: { x: cx, y: cy - 52 },
    left: { x: cx - 60, y: cy },
    right: { x: cx + 60, y: cy },
  };
  const entry: Record<Side, Pt> = {
    bottom: { x: cx, y: H + 60 },
    top: { x: cx, y: -40 },
    left: { x: -40, y: cy },
    right: { x: W + 40, y: cy },
  };
  const teamPilePt = (team: number): Pt => (team === myTeam ? { x: 32, y: H - 40 } : { x: W - 32, y: 40 });
  const potPt: Pt = { x: 32, y: 44 };

  const finished = game.phase === 'finished' && !!game.result;
  const last = game.lastTrick;
  const myTurn = game.phase === 'playing' && game.turn === seat;
  const iAmBidder = game.bidder === seat;
  const bidOf = (s: Seat) => game.bids.find((b) => b.seat === s)?.bid;

  const seatLabel = (side: Side) => {
    const s = seatAt(side);
    const b = bidOf(s);
    const active = game.turn === s && game.phase !== 'finished';
    return (
      <View style={[styles.seatLabel, styles[`label_${side}`]]} pointerEvents="none">
        <View style={styles.nameRow}>
          {active && <TurnPulse />}
          <Avatar id={players[s]?.avatar} size={22} />
          <Text style={[styles.seatName, teamOf(s) === myTeam && styles.allyName, active && styles.activeSeat]}>
            {nameOf(s)}{s === seat ? ' (you)' : ''}{s === game.bidder ? ' ★' : ''}{!players[s]?.connected ? ' 🤖 (away)' : ''}
          </Text>
        </View>
        {game.phase === 'bidding' && b !== undefined ? (
          <PopIn key={`bid-${s}-${b}`} style={styles.bidBubble}>
            <Text style={styles.bidBubbleText}>{b === 'pass' ? 'Pass' : `Bid ${b}`}</Text>
          </PopIn>
        ) : (
          <Text style={styles.small}>
            {game.handCounts[s]} in hand{s === game.bidder && game.hasHiddenCard ? ' · 🂠 rang' : ''}
          </Text>
        )}
      </View>
    );
  };

  const bidTeam = game.bidder !== null ? teamOf(game.bidder) : null;
  const target = (team: number) => (bidTeam === null ? '' : team === bidTeam ? ` / ${game.bid}` : '');

  let status: string;
  if (game.phase === 'bidding') {
    status = game.turn === seat ? `Your bid — you see 5 cards. Bid ${game.minBid}–13 for your team, or pass.` : `${nameOf(game.turn)} is bidding…`;
  } else if (game.phase === 'choosing') {
    status = iAmBidder ? `You won the bid (${game.bid}). Tap a card to hide it face down — its suit is the rang.` : `${nameOf(game.bidder!)} is hiding the rang…`;
  } else if (finished) {
    status = 'Game over';
  } else if (myTurn && iAmBidder && !game.revealed && game.hand.length === 0) {
    status = 'Only your hidden card is left — reveal the rang.';
  } else if (myTurn) {
    status = game.trick.length
      ? game.canReveal && !iAmBidder ? "You can't follow suit — play any card, or reveal the rang." : 'Your turn — follow suit if you can.'
      : 'Your turn — lead any card.';
  } else {
    status = `Waiting for ${nameOf(game.turn)}…`;
  }
  if (collecting && last && !finished) status = `${nameOf(last.winner)} won the trick. ${status}`;

  const potShown = shownPiles?.[1] ?? 0;

  return (
    <View style={styles.flex}>
      {header}
      <View style={styles.teams}>
        <Text style={[styles.teamText, styles.allyName]}>You & {nameOf(seat + 2)}{bidTeam === myTeam ? ' (bidding)' : ''}</Text>
        <Text style={styles.teamText}>vs</Text>
        <Text style={styles.teamText}>{nameOf((seat + 1) % 4)} & {nameOf((seat + 3) % 4)}{bidTeam !== null && bidTeam !== myTeam ? ' (bidding)' : ''}</Text>
      </View>

      <FxTable style={styles.table} onLayout={onLayout} glow={myTurn || (game.phase === 'bidding' && game.turn === seat) || (game.phase === 'choosing' && iAmBidder)} shakeKey={game.revealed ? `rev-${game.revealedAt}` : last?.collected ? `col-${game.tricksPlayed}` : null}>
        {W > 0 && (
          <>
            {SIDES.map((side) => <React.Fragment key={side}>{seatLabel(side)}</React.Fragment>)}

            <View style={[styles.teamPile, { left: 6, bottom: 6 }]} pointerEvents="none">
              <PileStack count={(shownPiles?.[0][myTeam] ?? 0) * 4} w={34} h={48} label={`Us · ${shownPiles?.[0][myTeam] ?? 0}${target(myTeam)}`} />
            </View>
            <View style={[styles.teamPile, { right: 6, top: 6 }]} pointerEvents="none">
              <PileStack count={(shownPiles?.[0][1 - myTeam] ?? 0) * 4} w={34} h={48} label={`Them · ${shownPiles?.[0][1 - myTeam] ?? 0}${target(1 - myTeam)}`} />
            </View>
            {game.revealed && (
              <View style={[styles.teamPile, { left: 6, top: 6 }]} pointerEvents="none">
                <PileStack count={potShown * 4} w={30} h={42} label={`Middle · ${potShown}`} />
              </View>
            )}

            {game.phase === 'choosing' && game.bidder !== null && (
              <ChoosingAnim
                key={`choose-${game.bidder}`}
                at={slot[sideOf(game.bidder)]}
                center={{ x: cx, y: cy }}
                label={iAmBidder ? 'Hide a card below' : `${nameOf(game.bidder)} is hiding the rang…`}
              />
            )}
            {game.revealed && game.rang && game.revealedAt === game.tricksPlayed && (
              <PopIn key={`reveal-${game.revealedAt}`} fadeAfter={1800} style={[styles.reveal, { left: cx - 70, top: cy - 70 }]}>
                <Text style={[styles.revealSuit, isRed(game.rang) && styles.red]}>{SUIT_SYMBOL[game.rang]}</Text>
                <Text style={styles.revealText}>RANG</Text>
                {game.revealedBy !== null && <Text style={styles.revealBy}>by {nameOf(game.revealedBy)}</Text>}
              </PopIn>
            )}

            {game.trick.map(({ seat: s, card }) => (
              <MovingCard key={card.id} card={card} from={topLeft(entry[sideOf(s)])} to={topLeft(slot[sideOf(s)])} tilt={TILT[sideOf(s)]} />
            ))}

            {collecting && last && (
              <>
                {last.plays.map(({ seat: s, card }, i) => {
                  const side = sideOf(s);
                  const dest = last.to === 'pot' && !last.collected ? potPt : teamPilePt(teamOf(last.winner));
                  return (
                    <MovingCard
                      key={`${game.tricksPlayed}-${card.id}`}
                      card={card}
                      from={topLeft(i === last.plays.length - 1 ? entry[side] : slot[side])}
                      to={topLeft(slot[side])}
                      hold={HOLD_MS}
                      dest={topLeft(dest)}
                      tilt={TILT[side]}
                      highlight={s === last.winner}
                    />
                  );
                })}
                {last.collected && (
                  <>
                    {/* The middle pile slides to the team that won two in a row. */}
                    {[0, 1, 2, 3].map((i) => (
                      <MovingCard
                        key={`${game.tricksPlayed}-pot-${i}`}
                        card={null}
                        from={topLeft(potPt)}
                        to={topLeft(potPt)}
                        hold={HOLD_MS + 150 + i * 70}
                        dest={topLeft(teamPilePt(last.collected!.team))}
                        tilt={i * 5 - 8}
                      />
                    ))}
                    <PopIn key={`collect-${game.tricksPlayed}`} delay={HOLD_MS} fadeAfter={1600} style={styles.bankToast}>
                      <Text style={styles.bankText}>
                        ✨ {nameOf(last.winner)} won twice in a row — {last.collected.tricks} trick{last.collected.tricks === 1 ? '' : 's'} to {last.collected.team === myTeam ? 'us' : 'them'}!
                      </Text>
                    </PopIn>
                  </>
                )}
              </>
            )}
          </>
        )}

        {W > 0 && <ReactionLayer reactions={reactions} speaking={voice?.speaking ?? null} sideOf={sideOf} />}
        {finished && game.result && (
          <PopIn delay={HOLD_MS + FLY_MS} style={styles.resultCard}>
            <Text style={styles.resultTitle}>{game.result.winner === myTeam ? '🏆 Your team wins!' : 'Opponents win'}</Text>
            <Text style={styles.resultLine}>
              {nameOf(game.result.bidder)} bid {game.result.bid} — {game.result.tricks[game.result.biddingTeam] >= game.result.bid ? 'made it' : 'fell short'}
            </Text>
            <Text style={styles.resultLine}>Our tricks: {game.result.tricks[myTeam]}</Text>
            <Text style={styles.resultLine}>Their tricks: {game.result.tricks[1 - myTeam]}</Text>
            {game.result.uncollected > 0 && <Text style={styles.resultNote}>{game.result.uncollected} trick(s) left uncollected in the middle.</Text>}
            <Pressable style={[styles.button, styles.smallButton]} onPress={() => emit('playAgain', {})}>
              <Text style={styles.buttonText}>Play again</Text>
            </Pressable>
          </PopIn>
        )}
      </FxTable>
      {celebrate && <Confetti />}

      <View style={styles.statusRow}>
        <Text style={styles.status}>{status}</Text>
        {room.deadlineAt && !finished && <Countdown key={room.deadlineAt} at={room.deadlineAt} />}
      </View>
      {message && <ShakeText key={message} text={message} />}

      {game.phase === 'bidding' && game.turn === seat && (
        <View style={styles.bidRow}>
          <Pressable style={[styles.bidButton, styles.passButton]} onPress={() => emit('bid', { bid: 'pass' })}>
            <Text style={styles.bidText}>Pass</Text>
          </Pressable>
          {[8, 9, 10, 11, 12, 13].filter((n) => n >= game.minBid).map((n, i) => (
            <PopIn key={n} delay={i * 50}>
              <Pressable style={styles.bidButton} onPress={() => emit('bid', { bid: n })} accessibilityLabel={`Bid ${n}`}>
                <Text style={styles.bidText}>{n}</Text>
              </Pressable>
            </PopIn>
          ))}
        </View>
      )}

      {(game.canReveal || game.hiddenCard) && game.phase === 'playing' && (
        <View style={styles.revealRow}>
          {game.hiddenCard && (
            <View style={styles.hiddenWrap}>
              <Image source={imageFor(game.hiddenCard)} style={styles.hiddenCard} resizeMode="contain" />
              <Text style={styles.small}>Your hidden rang</Text>
            </View>
          )}
          {game.canReveal && (
            <PopIn>
              <Pressable style={[styles.button, styles.revealButton]} onPress={() => emit('reveal', {})}>
                <Text style={styles.buttonText}>Reveal rang</Text>
              </Pressable>
            </PopIn>
          )}
        </View>
      )}

      <TableTools emit={emit} voice={voice} />

      <GHScrollView horizontal style={styles.handScroll} contentContainerStyle={styles.hand} showsHorizontalScrollIndicator={false}>
        {sortedHand.map((card, i) => {
          const hiding = game.phase === 'choosing' && iAmBidder;
          return (
            <SwipeCard
              key={card.id}
              image={imageFor(card)}
              label={`${rankLabel(card.rank)} of ${card.suit}`}
              index={i}
              myTurn={myTurn || hiding}
              legal={hiding || game.legalCardIds.includes(card.id)}
              onPlay={() => emit(hiding ? 'chooseRang' : 'playCard', { cardId: card.id })}
            />
          );
        })}
      </GHScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0b0404' },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  joinBox: { flex: 1, justifyContent: 'center', padding: 16, gap: 12, maxWidth: 420, width: '100%', alignSelf: 'center' },
  title: { color: '#d4af37', fontSize: 40, fontWeight: '800', textAlign: 'center', marginBottom: 12 },
  urlToggleRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 4 },
  chip: { backgroundColor: 'rgba(255, 255, 255, 0.1)', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: '#5a1a1a' },
  chipActive: { backgroundColor: '#7a1016', borderColor: '#d4af37' },
  chipText: { color: '#e5f5ea', fontSize: 12, fontWeight: '600' },
  input: { backgroundColor: 'rgba(0,0,0,0.55)', color: '#f3e9dc', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: '#d4af37' },
  button: {
    backgroundColor: '#c4161f', borderRadius: 12, padding: 14, alignItems: 'center', borderWidth: 1.5, borderColor: '#ffd98a',
    shadowColor: '#c4161f', shadowOpacity: 0.7, shadowRadius: 12, elevation: 6,
  },
  buttonText: { color: '#f3e9dc', fontWeight: '900', fontSize: 16, letterSpacing: 1 },
  error: { color: '#ffb4a8', textAlign: 'center', marginTop: 6, paddingHorizontal: 16 },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#1a0708', padding: 12,
    borderBottomWidth: 1, borderBottomColor: '#7a5a1c',
  },
  headerText: { color: '#d4af37', fontWeight: '700' },
  rangBadge: { backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 3, borderWidth: 2, borderColor: '#d4af37' },
  rangBadgeText: { fontWeight: '800', color: '#000' },
  leave: { color: '#ffb4a8' },
  teams: { flexDirection: 'row', justifyContent: 'center', gap: 10, paddingVertical: 6 },
  teamText: { color: '#c9b3a3', fontSize: 12 },
  table: {
    flex: 1, backgroundColor: '#2a080b', margin: 8, borderRadius: 22, overflow: 'hidden',
    shadowColor: '#c4161f', shadowOpacity: 0.5, shadowRadius: 18, elevation: 8,
    borderWidth: 3, borderColor: '#7a5a1c',
  },
  seatLabel: { position: 'absolute', alignItems: 'center' },
  label_bottom: { bottom: 6, left: 0, right: 0 },
  label_top: { top: 6, left: 0, right: 0 },
  label_left: { left: 6, top: '38%' },
  label_right: { right: 6, top: '38%' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  seatName: { color: '#fff', fontWeight: '600' },
  allyName: { color: '#ffd98a' },
  activeSeat: { color: '#d4af37' },
  pulse: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#d4af37' },
  small: { color: '#c9b3a3', fontSize: 11 },
  moving: { position: 'absolute', left: 0, top: 0, width: CW, height: CH, borderRadius: 6 },
  winnerGlow: { shadowColor: '#ffd84d', shadowOpacity: 1, shadowRadius: 12, elevation: 12, borderWidth: 2, borderColor: '#ffd84d' },
  tableCard: { width: CW, height: CH, borderRadius: 5, backgroundColor: '#fff' },
  back: { backgroundColor: '#8e1b1b', borderRadius: 4, borderWidth: 2, borderColor: '#fff', padding: 2 },
  backInner: { flex: 1, borderRadius: 2, borderWidth: 1, borderColor: '#d4af37', alignItems: 'center', justifyContent: 'center' },
  backSymbol: { color: '#d4af37' },
  pile: { alignItems: 'center' },
  emptyPile: { position: 'absolute', left: 0, borderRadius: 4, borderWidth: 1, borderStyle: 'dashed', borderColor: '#8a6a2a' },
  qmark: { position: 'absolute', top: 18, left: 0, right: 0, textAlign: 'center', color: '#fff', fontWeight: '800', fontSize: 18 },
  pileLabel: { color: '#c9b3a3', fontSize: 10, marginTop: 2 },
  pileCount: { color: '#d4af37', fontWeight: '800', fontSize: 13 },
  teamPile: { position: 'absolute' },
  bankToast: {
    position: 'absolute', alignSelf: 'center', top: '44%', backgroundColor: 'rgba(10,46,24,0.92)',
    borderColor: '#d4af37', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginHorizontal: 16,
  },
  bankText: { color: '#ffe48a', fontWeight: '700', textAlign: 'center' },
  resultCard: {
    position: 'absolute', alignSelf: 'center', top: '28%', backgroundColor: '#1a0708', borderColor: '#d4af37',
    borderWidth: 2, borderRadius: 16, padding: 20, alignItems: 'center', minWidth: 240,
  },
  resultTitle: { color: '#d4af37', fontSize: 24, fontWeight: '800', marginBottom: 8 },
  resultLine: { color: '#fff', fontSize: 16, marginTop: 2 },
  resultNote: { color: '#a8907f', fontSize: 11, marginTop: 8 },
  faded: { opacity: 0.45 },
  status: { color: '#fff', textAlign: 'center', paddingHorizontal: 16, paddingVertical: 4 },
  suitRow: { flexDirection: 'row', justifyContent: 'center', gap: 12, padding: 8 },
  suitButton: { alignItems: 'center', padding: 4, borderRadius: 8, borderWidth: 2, borderColor: '#d4af37', backgroundColor: 'rgba(0,0,0,0.2)' },
  suitCard: { width: 62, height: 90, borderRadius: 5, backgroundColor: '#fff' },
  suitName: { color: '#ffe48a', fontSize: 11, fontWeight: '700', marginTop: 2, textTransform: 'capitalize' },
  backLink: { color: '#d4af37', fontSize: 16, marginBottom: 4 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  choosingBadge: {
    position: 'absolute', width: 68, height: 68, borderRadius: 34, backgroundColor: '#f3e9dc', alignItems: 'center', justifyContent: 'center',
    borderWidth: 3, borderColor: '#d4af37', shadowColor: '#ffd84d', shadowOpacity: 0.9, shadowRadius: 16, elevation: 10,
  },
  choosingSuit: { fontSize: 40, color: '#111' },
  choosingText: { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: '#ffd98a', fontWeight: '800' },
  reveal: {
    position: 'absolute', width: 140, height: 140, borderRadius: 70, backgroundColor: '#f3e9dc', alignItems: 'center', justifyContent: 'center',
    borderWidth: 4, borderColor: '#d4af37', shadowColor: '#c4161f', shadowOpacity: 1, shadowRadius: 24, elevation: 14,
  },
  revealSuit: { fontSize: 72, color: '#111', lineHeight: 80 },
  revealText: { color: '#7a1016', fontWeight: '900', letterSpacing: 4 },
  restart: { color: '#ffd98a', fontWeight: '700' },
  restartArmed: { color: '#ff8a7a' },
  formPanel: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', width: '92%', marginVertical: 'auto' },
  red: { color: '#c0392b' },
  handScroll: { flexGrow: 0 },
  hand: { paddingHorizontal: 8, paddingTop: 30, paddingBottom: 8, gap: 4 },
  handCard: { borderRadius: 6, borderWidth: 2, borderColor: 'transparent' },
  legal: { borderColor: '#d4af37' },
  handImage: { width: 64, height: 92 },
  playerLine: { color: '#fff', marginTop: 4 },
  or: { color: '#a8907f', textAlign: 'center' },
  buttonAlt: { backgroundColor: 'transparent', borderWidth: 2, borderColor: '#d4af37' },
  buttonAltText: { color: '#d4af37' },
  smallButton: { marginTop: 14, paddingVertical: 10, paddingHorizontal: 22 },
  offline: { backgroundColor: '#8e1b1b', color: '#fff', textAlign: 'center', padding: 4, fontSize: 12 },
  roomCode: { color: '#d4af37', fontSize: 48, fontWeight: '900', letterSpacing: 6, marginBottom: 8 },
  statusRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' },
  countdown: { color: '#ffe48a', fontWeight: '700' },
  countdownLow: { color: '#ff8a7a' },
  revealBy: { color: '#7a1016', fontSize: 11, fontWeight: '700' },
  bidBubble: { backgroundColor: '#f3e9dc', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, marginTop: 2, borderWidth: 1, borderColor: '#d4af37' },
  bidBubbleText: { color: '#7a1016', fontWeight: '900', fontSize: 12 },
  bidRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8, padding: 6 },
  bidButton: { minWidth: 44, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 10, backgroundColor: '#c4161f', borderWidth: 1.5, borderColor: '#ffd98a', alignItems: 'center' },
  passButton: { backgroundColor: 'rgba(0,0,0,0.5)', borderColor: '#d4af37' },
  bidText: { color: '#f3e9dc', fontWeight: '900', fontSize: 16 },
  revealRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 14, paddingTop: 4 },
  revealButton: { paddingVertical: 10, paddingHorizontal: 18 },
  hiddenWrap: { alignItems: 'center' },
  hiddenCard: { width: 40, height: 58, borderRadius: 4, backgroundColor: '#fff', borderWidth: 2, borderColor: '#d4af37' },
  floatEmoji: { fontSize: 34, position: 'absolute' },
  reactionSpot: { position: 'absolute', minWidth: 60, minHeight: 40, alignItems: 'center' },
  speaking: { backgroundColor: 'rgba(10,46,24,0.92)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, borderColor: '#d4af37' },
  speakingText: { color: '#ffe48a', fontWeight: '800', fontSize: 11 },
  emojiRow: { paddingHorizontal: 8, gap: 6, paddingTop: 4 },
  emojiButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#7a5a1c' },
  emojiText: { fontSize: 24 },
  toolRow: { flexDirection: 'row', justifyContent: 'center', gap: 10, paddingTop: 6 },
  toolButton: { minWidth: 44, height: 40, borderRadius: 20, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1.5, borderColor: '#d4af37' },
  toolOn: { backgroundColor: '#7a1016' },
  toolText: { color: '#f3e9dc', fontWeight: '800', fontSize: 15 },
  talkButton: { paddingHorizontal: 18 },
  talkOn: { backgroundColor: '#c4161f', borderColor: '#ffd98a' },
  thullaBurst: { backgroundColor: '#c4161f', borderColor: '#ffd98a' },
  thullaWord: { color: '#fff', fontWeight: '900', fontSize: 26, letterSpacing: 2 },
  lanListInner: { gap: 8 },
  lanRoom: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: '#7a5a1c' },
  lanPressed: { backgroundColor: '#7a1016', borderColor: '#ffd98a' },
  lanAvatars: { flexDirection: 'row' },
  lanOverlap: { marginLeft: -10 },
  lanTitle: { color: '#f3e9dc', fontWeight: '800' },
  lanJoin: { color: '#ffd98a', fontWeight: '900' },
  lobbyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
});
