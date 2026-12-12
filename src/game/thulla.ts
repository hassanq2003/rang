// Thulla (Bhabhi / Get Away) rules engine. Pure TypeScript, shared by the
// app, the server and node:test. The goal is to get rid of your cards; the
// last player still holding cards loses.
//
// - All 52 cards are dealt. The holder of the Ace of Spades leads it.
// - Follow the led suit if you can.
// - If everyone follows, the trick is discarded and the highest card leads next.
// - If someone can't follow, they throw any card: a "thulla". The trick stops at
//   once and the player with the highest card of the led suit picks up every
//   card on the table, then leads the next trick.
// - The first trick (Ace of Spades) can't be thulla'd: void players just discard.
// - Empty your hand and you're safe. The last player with cards loses.

import { createDeck, shuffle, type Card, type Rng, type Result, type Suit } from './rang.ts';

export type { Card, Suit } from './rang.ts';

export interface ThullaPlay {
  seat: number;
  card: Card;
}

export interface ThullaTrick {
  plays: ThullaPlay[];
  /** 'discard' when everyone followed suit, 'thulla' when someone couldn't. */
  outcome: 'discard' | 'thulla';
  /** Highest card of the led suit: leads next and, after a thulla, picks the cards up. */
  winner: number;
  /** The player who threw the thulla card. */
  thullaBy: number | null;
}

export interface ThullaResult {
  /** Seats in the order they got rid of their cards (1st = safest). */
  finishOrder: number[];
  /** The last player holding cards, or null if the last players went out together. */
  loser: number | null;
}

export interface ThullaState {
  phase: 'playing' | 'finished';
  players: number;
  hands: Card[][];
  turn: number;
  trick: ThullaPlay[];
  /** Seats that had cards when this trick started, in play order from the leader. */
  trickOrder: number[];
  firstTrick: boolean;
  lastTrick: ThullaTrick | null;
  tricksPlayed: number;
  discarded: number;
  finishOrder: number[];
  result: ThullaResult | null;
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export const ACE_OF_SPADES = '14_spades';

/** Seats with cards, clockwise starting at `from`. */
function orderFrom(hands: Card[][], from: number): number[] {
  const n = hands.length;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = (from + i) % n;
    if (hands[s].length) out.push(s);
  }
  return out;
}

/** First seat with cards at or after `from`, clockwise. */
function nextWithCards(hands: Card[][], from: number): number {
  return orderFrom(hands, from)[0] ?? from;
}

export function startThulla(rng: Rng = Math.random, players = 4): ThullaState {
  if (players < 3 || players > 8) throw new Error('Thulla needs 3–8 players.');
  const deck = shuffle(createDeck(), rng);
  const hands: Card[][] = Array.from({ length: players }, () => []);
  const first = Math.floor(rng() * players);
  deck.forEach((c, i) => hands[(first + i) % players].push(c));
  const leader = hands.findIndex((h) => h.some((c) => c.id === ACE_OF_SPADES));
  return {
    phase: 'playing',
    players,
    hands,
    turn: leader,
    trick: [],
    trickOrder: orderFrom(hands, leader),
    firstTrick: true,
    lastTrick: null,
    tricksPlayed: 0,
    discarded: 0,
    finishOrder: [],
    result: null,
  };
}

const ledOf = (s: ThullaState): Suit | null => (s.trick.length ? s.trick[0].card.suit : null);

export function thullaLegalCards(s: ThullaState, seat: number): Card[] {
  const hand = s.hands[seat];
  if (s.phase !== 'playing' || s.turn !== seat) return [];
  if (s.firstTrick && s.trick.length === 0) return hand.filter((c) => c.id === ACE_OF_SPADES);
  const led = ledOf(s);
  if (!led) return hand;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length ? follow : hand;
}

/** Highest card of the led suit decides who leads next (and who picks up after a thulla). */
export function highestOfLed(plays: readonly ThullaPlay[]): number {
  const led = plays[0].card.suit;
  let best = plays[0];
  for (const p of plays) if (p.card.suit === led && p.card.rank > best.card.rank) best = p;
  return best.seat;
}

export function playThulla(state: ThullaState, seat: number, cardId: string): Result<ThullaState> {
  if (state.phase !== 'playing') return fail('The game is over.');
  if (seat !== state.turn) return fail("It's not your turn.");
  const card = state.hands[seat].find((c) => c.id === cardId);
  if (!card) return fail('That card is not in your hand.');
  if (!thullaLegalCards(state, seat).some((c) => c.id === cardId)) {
    if (state.firstTrick && state.trick.length === 0) return fail('The first trick starts with the Ace of Spades.');
    return fail(`You must follow suit: ${ledOf(state)} was led and you have ${ledOf(state)}.`);
  }

  const next = clone(state);
  next.hands[seat] = next.hands[seat].filter((c) => c.id !== cardId);
  next.trick.push({ seat, card });
  const led = next.trick[0].card.suit;
  const isThulla = card.suit !== led && !next.firstTrick;
  const pos = next.trickOrder.indexOf(seat);
  const complete = pos === next.trickOrder.length - 1;

  if (!isThulla && !complete) {
    next.turn = next.trickOrder[pos + 1];
    return ok(next);
  }

  const winner = highestOfLed(next.trick);
  let leader: number;
  if (isThulla) {
    next.hands[winner].push(...next.trick.map((p) => p.card));
    leader = winner;
  } else {
    next.discarded += next.trick.length;
    leader = nextWithCards(next.hands, winner);
  }
  next.lastTrick = { plays: next.trick, outcome: isThulla ? 'thulla' : 'discard', winner, thullaBy: isThulla ? seat : null };
  next.trick = [];
  next.firstTrick = false;
  next.tricksPlayed += 1;

  // Anyone whose hand is now empty is safe, in seat order from the leader.
  for (const s of next.trickOrder) if (!next.hands[s].length && !next.finishOrder.includes(s)) next.finishOrder.push(s);

  const left = next.hands.map((h, s) => (h.length ? s : -1)).filter((s) => s >= 0);
  if (left.length <= 1) {
    next.phase = 'finished';
    next.result = { finishOrder: next.finishOrder, loser: left[0] ?? null };
    next.turn = left[0] ?? leader;
    next.trickOrder = [];
    return ok(next);
  }
  next.turn = next.hands[leader].length ? leader : nextWithCards(next.hands, leader);
  next.trickOrder = orderFrom(next.hands, next.turn);
  return ok(next);
}

// ------------------------------------------------------------------ bots

/** Lead low from the longest suit; follow just under the top card; when void, throw your highest card. */
export function thullaBotCard(s: ThullaState, seat: number): Card {
  const legal = thullaLegalCards(s, seat);
  const led = ledOf(s);
  const byRank = (a: Card, b: Card) => a.rank - b.rank;
  if (!led) {
    const count = (suit: Suit) => s.hands[seat].filter((c) => c.suit === suit).length;
    return legal.slice().sort((a, b) => count(b.suit) - count(a.suit) || byRank(a, b))[0];
  }
  if (legal[0].suit !== led) return legal.slice().sort(byRank).at(-1)!; // thulla with the highest card
  const top = Math.max(...s.trick.filter((p) => p.card.suit === led).map((p) => p.card.rank));
  const under = legal.filter((c) => c.rank < top).sort(byRank);
  if (under.length) return under.at(-1)!;
  return legal.slice().sort(byRank).at(-1)!; // we're on top anyway: dump the biggest card
}

export function thullaBotStep(s: ThullaState): Result<ThullaState> {
  if (s.phase !== 'playing') return fail('The game is over.');
  return playThulla(s, s.turn, thullaBotCard(s, s.turn).id);
}

// ----------------------------------------------------------- player view

export interface ThullaView {
  kind: 'thulla';
  seat: number;
  phase: ThullaState['phase'];
  hand: Card[];
  legalCardIds: string[];
  handCounts: number[];
  turn: number;
  trick: ThullaPlay[];
  firstTrick: boolean;
  lastTrick: ThullaTrick | null;
  tricksPlayed: number;
  discarded: number;
  finishOrder: number[];
  result: ThullaResult | null;
}

export function thullaViewFor(s: ThullaState, seat: number): ThullaView {
  return {
    kind: 'thulla',
    seat,
    phase: s.phase,
    hand: s.hands[seat],
    legalCardIds: thullaLegalCards(s, seat).map((c) => c.id),
    handCounts: s.hands.map((h) => h.length),
    turn: s.turn,
    trick: s.trick,
    firstTrick: s.firstTrick,
    lastTrick: s.lastTrick,
    tricksPlayed: s.tricksPlayed,
    discarded: s.discarded,
    finishOrder: s.finishOrder,
    result: s.result,
  };
}
