// Rang rules engine (bidding + hidden rang variant). Pure TypeScript with no
// imports so it runs in the Expo client, the Node server and node:test.
//
// Flow: deal 5 each → bidding (8–13 or pass) → bidder hides one card whose
// suit is the rang → deal to 13 → 13 tricks. The rang stays hidden until the
// bidder (any time) or a player who can't follow suit reveals it. Before the
// reveal tricks go straight to the winning team; after it they pile up in the
// middle and are collected when the same player wins two tricks in a row.

export type Suit = 'hearts' | 'diamonds' | 'clubs' | 'spades';
export const SUITS: readonly Suit[] = ['hearts', 'diamonds', 'clubs', 'spades'];

/** 2..10 face value, 11 = J, 12 = Q, 13 = K, 14 = A. */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export interface Card {
  id: string; // e.g. "14_hearts"
  suit: Suit;
  rank: Rank;
}

export type Seat = 0 | 1 | 2 | 3;
export type Team = 0 | 1;
export const PLAYER_COUNT = 4;
export const HAND_SIZE = 13;
export const FIRST_DEAL = 5;
export const MIN_BID = 8;
export const MAX_BID = 13;
export const TRICKS = 13;

export interface Play {
  seat: Seat;
  card: Card;
}

export type BidValue = number | 'pass';
export interface BidEntry {
  seat: Seat;
  bid: BidValue;
}

export type Phase = 'bidding' | 'choosing' | 'playing' | 'finished';

export interface StreakState {
  seat: Seat;
  count: number; // consecutive tricks won by `seat` since the rang was revealed
}

export interface LastTrick {
  plays: Play[];
  winner: Seat;
  /** Where the trick went: straight to the winner's team, or into the middle pile. */
  to: 'team' | 'pot';
  /** Set when the winner's second win in a row collected the middle pile. */
  collected: { team: Team; tricks: number } | null;
}

export interface GameResult {
  bid: number;
  bidder: Seat;
  biddingTeam: Team;
  tricks: [number, number];
  /** Tricks still waiting in the middle at the end; they count for nobody. */
  uncollected: number;
  winner: Team;
}

export interface GameState {
  phase: Phase;
  dealer: Seat;
  hands: [Card[], Card[], Card[], Card[]];
  /** Undealt cards (until the rang is chosen). */
  stock: Card[];
  turn: Seat;
  bids: BidEntry[];
  bidder: Seat | null;
  bid: number | null;
  rang: Suit | null;
  /** The bidder's face-down rang card; returns to their hand when revealed. */
  hiddenCard: Card | null;
  revealed: boolean;
  revealedBy: Seat | null;
  /** Value of tricksPlayed when the rang was revealed (for the reveal animation). */
  revealedAt: number | null;
  trick: Play[];
  lastTrick: LastTrick | null;
  tricksPlayed: number;
  teamTricks: [number, number];
  /** Tricks waiting in the middle (after the reveal). */
  pot: number;
  streak: StreakState | null;
  result: GameResult | null;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

// ---------------------------------------------------------------- basics

export function makeCard(rank: Rank, suit: Suit): Card {
  return { id: `${rank}_${suit}`, rank, suit };
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) for (const rank of RANKS) deck.push(makeCard(rank, suit));
  return deck;
}

export type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const teamOf = (seat: Seat): Team => (seat % 2) as Team;
export const partnerOf = (seat: Seat): Seat => ((seat + 2) % 4) as Seat;
/** Clockwise: seat 0 → 1 → 2 → 3 → 0. Partners (0/2, 1/3) sit opposite. */
export const nextSeat = (seat: Seat): Seat => ((seat + 1) % 4) as Seat;

const RANK_LABEL: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const rankLabel = (rank: Rank): string => RANK_LABEL[rank] ?? String(rank);
export const cardLabel = (card: Card): string => `${rankLabel(card.rank)} of ${card.suit}`;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

// --------------------------------------------------------------- ranking

/**
 * Strength of a card in a trick. `rang` is null while the rang is hidden:
 * then only the led suit can win. Once revealed, any rang card beats any
 * other suit (even the 2 beats an Ace). Within a group A is high, 2 low.
 */
export function cardStrength(card: Card, ledSuit: Suit, rang: Suit | null): number {
  if (rang && card.suit === rang) return 200 + card.rank;
  if (card.suit === ledSuit) return 100 + card.rank;
  return 0;
}

export function beats(a: Card, b: Card, ledSuit: Suit, rang: Suit | null): boolean {
  return cardStrength(a, ledSuit, rang) > cardStrength(b, ledSuit, rang);
}

export function trickWinner(plays: readonly Play[], rang: Suit | null): Seat {
  if (plays.length === 0) throw new Error('Empty trick');
  const led = plays[0].card.suit;
  let best = plays[0];
  for (const p of plays.slice(1)) if (beats(p.card, best.card, led, rang)) best = p;
  return best.seat;
}

// ----------------------------------------------------------- legal plays

/** Follow the led suit if you can; otherwise any card. The leader may lead anything. */
export function validatePlay(hand: readonly Card[], card: Card, ledSuit: Suit | null): Result<true> {
  if (!hand.some((c) => c.id === card.id)) return fail('That card is not in your hand.');
  if (ledSuit && card.suit !== ledSuit && hand.some((c) => c.suit === ledSuit)) {
    return fail(`You must follow suit: ${ledSuit} was led and you have ${ledSuit}.`);
  }
  return ok(true);
}

export function legalCards(hand: readonly Card[], ledSuit: Suit | null): Card[] {
  return hand.filter((c) => validatePlay(hand, c, ledSuit).ok);
}

const ledSuitOf = (s: GameState): Suit | null => (s.trick.length ? s.trick[0].card.suit : null);

// ----------------------------------------------------------- game flow

/** Deals 5 cards to each player and starts the bidding with the player after the dealer. */
export function startGame(rng: Rng = Math.random, dealer?: Seat): GameState {
  const deck = shuffle(createDeck(), rng);
  const d: Seat = dealer ?? (Math.floor(rng() * PLAYER_COUNT) as Seat);
  const hands: GameState['hands'] = [[], [], [], []];
  let s = nextSeat(d);
  for (let i = 0; i < PLAYER_COUNT; i++) {
    hands[s] = deck.slice(i * FIRST_DEAL, (i + 1) * FIRST_DEAL);
    s = nextSeat(s);
  }
  return {
    phase: 'bidding',
    dealer: d,
    hands,
    stock: deck.slice(PLAYER_COUNT * FIRST_DEAL),
    turn: nextSeat(d),
    bids: [],
    bidder: null,
    bid: null,
    rang: null,
    hiddenCard: null,
    revealed: false,
    revealedBy: null,
    revealedAt: null,
    trick: [],
    lastTrick: null,
    tricksPlayed: 0,
    teamTricks: [0, 0],
    pot: 0,
    streak: null,
    result: null,
  };
}

export function highestBid(bids: readonly BidEntry[]): { seat: Seat; bid: number } | null {
  let best: { seat: Seat; bid: number } | null = null;
  for (const b of bids) if (b.bid !== 'pass' && (!best || b.bid > best.bid)) best = { seat: b.seat, bid: b.bid };
  return best;
}

/** Lowest bid the next bidder may make (MAX_BID + 1 means only "pass" is possible). */
export const minNextBid = (bids: readonly BidEntry[]): number => Math.max(MIN_BID, (highestBid(bids)?.bid ?? MIN_BID - 1) + 1);

/** One bidding round: each player, clockwise from the dealer's left, bids once (8–13, higher than before) or passes. */
export function placeBid(state: GameState, seat: Seat, bid: BidValue): Result<GameState> {
  if (state.phase !== 'bidding') return fail('Bidding is over.');
  if (seat !== state.turn) return fail("It's not your turn to bid.");
  if (bid !== 'pass') {
    if (!Number.isInteger(bid) || bid < MIN_BID || bid > MAX_BID) return fail(`Bids run from ${MIN_BID} to ${MAX_BID}.`);
    if (bid < minNextBid(state.bids)) return fail(`You must bid at least ${minNextBid(state.bids)} or pass.`);
  }
  const next = clone(state);
  next.bids.push({ seat, bid });
  next.turn = nextSeat(seat);
  if (next.bids.length === PLAYER_COUNT) {
    const high = highestBid(next.bids);
    next.bidder = high ? high.seat : nextSeat(next.dealer); // all passed: first player bids 8
    next.bid = high ? high.bid : MIN_BID;
    next.phase = 'choosing';
    next.turn = next.bidder;
  }
  return ok(next);
}

/** The bidder hides one of their cards face down; its suit is the rang. Then everyone is dealt to 13. */
export function chooseRang(state: GameState, seat: Seat, cardId: string): Result<GameState> {
  if (state.phase !== 'choosing') return fail('This is not the time to choose the rang.');
  if (seat !== state.bidder) return fail('Only the bidder chooses the rang.');
  const card = state.hands[seat].find((c) => c.id === cardId);
  if (!card) return fail('Pick one of your own cards to hide as the rang.');
  const next = clone(state);
  next.hands[seat] = next.hands[seat].filter((c) => c.id !== cardId);
  next.hiddenCard = card;
  next.rang = card.suit;
  let s = nextSeat(next.dealer);
  for (let i = 0; i < PLAYER_COUNT; i++) {
    const held = next.hands[s].length + (s === seat ? 1 : 0);
    next.hands[s].push(...next.stock.splice(0, HAND_SIZE - held));
    s = nextSeat(s);
  }
  next.phase = 'playing';
  next.turn = seat; // the bidder leads the first trick
  return ok(next);
}

/** The bidder may reveal any time during play; others only on their turn when they can't follow suit. */
export function canReveal(state: GameState, seat: Seat): boolean {
  if (state.phase !== 'playing' || state.revealed) return false;
  if (seat === state.bidder) return true;
  const led = ledSuitOf(state);
  return state.turn === seat && led !== null && !state.hands[seat].some((c) => c.suit === led);
}

export function reveal(state: GameState, seat: Seat): Result<GameState> {
  if (state.phase !== 'playing') return fail('The rang can only be revealed during play.');
  if (state.revealed) return fail('The rang is already revealed.');
  if (!canReveal(state, seat)) return fail('You can reveal the rang only when you cannot follow the led suit.');
  const next = clone(state);
  next.revealed = true;
  next.revealedBy = seat;
  next.revealedAt = next.tricksPlayed;
  if (next.bidder !== null && next.hiddenCard) next.hands[next.bidder].push(next.hiddenCard);
  next.hiddenCard = null;
  next.streak = null;
  return ok(next);
}

export function playCard(state: GameState, seat: Seat, cardId: string): Result<GameState> {
  if (state.phase === 'bidding') return fail('Bidding is still going on.');
  if (state.phase === 'choosing') return fail('Wait for the bidder to choose the rang.');
  if (state.phase === 'finished') return fail('The game is over.');
  if (seat !== state.turn) return fail("It's not your turn.");
  if (state.hiddenCard?.id === cardId && seat === state.bidder) return fail('Reveal the rang before playing your hidden card.');
  const hand = state.hands[seat];
  const card = hand.find((c) => c.id === cardId);
  if (!card) return fail('That card is not in your hand.');
  const check = validatePlay(hand, card, ledSuitOf(state));
  if (!check.ok) return fail(check.error);

  const next = clone(state);
  next.hands[seat] = next.hands[seat].filter((c) => c.id !== cardId);
  next.trick.push({ seat, card });
  if (next.trick.length < PLAYER_COUNT) {
    next.turn = nextSeat(seat);
    return ok(next);
  }

  const winner = trickWinner(next.trick, next.revealed ? next.rang : null);
  const team = teamOf(winner);
  let to: LastTrick['to'] = 'team';
  let collected: LastTrick['collected'] = null;
  if (!next.revealed) {
    next.teamTricks[team] += 1;
  } else {
    to = 'pot';
    next.pot += 1;
    const count = next.streak?.seat === winner ? next.streak.count + 1 : 1;
    next.streak = { seat: winner, count };
    if (count % 2 === 0) {
      collected = { team, tricks: next.pot };
      next.teamTricks[team] += next.pot;
      next.pot = 0;
    }
  }
  next.lastTrick = { plays: next.trick, winner, to, collected };
  next.trick = [];
  next.tricksPlayed += 1;
  next.turn = winner;
  if (next.tricksPlayed === TRICKS) {
    next.phase = 'finished';
    next.result = computeResult(next);
  }
  return ok(next);
}

export function computeResult(s: Pick<GameState, 'bid' | 'bidder' | 'teamTricks' | 'pot'>): GameResult {
  const bidder = s.bidder as Seat;
  const biddingTeam = teamOf(bidder);
  const bid = s.bid as number;
  const made = s.teamTricks[biddingTeam] >= bid;
  return {
    bid,
    bidder,
    biddingTeam,
    tricks: [s.teamTricks[0], s.teamTricks[1]],
    uncollected: s.pot,
    winner: made ? biddingTeam : ((1 - biddingTeam) as Team),
  };
}

// ------------------------------------------------------------------ bots

const HIGH = (c: Card) => c.rank >= 12; // Q, K, A

/** Bid 8 with two high cards in one suit (9 with three, or a long strong suit); otherwise pass. */
export function botBid(hand: readonly Card[], bids: readonly BidEntry[]): BidValue {
  let want = 0;
  for (const suit of SUITS) {
    const cards = hand.filter((c) => c.suit === suit);
    const high = cards.filter(HIGH).length;
    if (high >= 3 || (high >= 2 && cards.length >= 4)) want = Math.max(want, 9);
    else if (high >= 2) want = Math.max(want, 8);
  }
  const min = minNextBid(bids);
  return want >= min ? min : 'pass';
}

/** Hide the lowest card of the longest (then strongest) suit. */
export function botHideCard(hand: readonly Card[]): Card {
  let best: Suit = hand[0].suit;
  let score = -1;
  for (const suit of SUITS) {
    const cards = hand.filter((c) => c.suit === suit);
    const s = cards.length * 100 + cards.reduce((n, c) => n + c.rank, 0);
    if (cards.length && s > score) [best, score] = [suit, s];
  }
  return hand.filter((c) => c.suit === best).reduce((a, b) => (b.rank < a.rank ? b : a));
}

export type BotAction = { type: 'reveal' } | { type: 'play'; cardId: string };

/** A simple strategy that always returns a legal action. */
export function botMove(state: GameState, seat: Seat): BotAction {
  const hand = state.hands[seat];
  const led = ledSuitOf(state);
  const isBidder = seat === state.bidder;
  // The bidder must reveal once only the hidden card is left.
  if (isBidder && !state.revealed && hand.length === 0) return { type: 'reveal' };
  // Defenders who can't follow force the reveal.
  const defender = state.bidder !== null && teamOf(seat) !== teamOf(state.bidder);
  if (defender && led && canReveal(state, seat)) return { type: 'reveal' };

  const known = state.revealed || isBidder ? state.rang : null; // what this bot knows
  const legal = legalCards(hand, led);
  const cheap = (c: Card) => (known && c.suit === known ? 100 : 0) + c.rank;
  const cheapest = (cards: Card[]) => cards.reduce((a, b) => (cheap(b) < cheap(a) ? b : a));
  if (!led) {
    const plain = legal.filter((c) => c.suit !== known);
    const pool = plain.length ? plain : legal;
    return { type: 'play', cardId: pool.reduce((a, b) => (b.rank > a.rank ? b : a)).id };
  }
  const active = state.revealed ? state.rang : null;
  const winSeat = trickWinner(state.trick, active);
  if (teamOf(winSeat) !== teamOf(seat)) {
    const best = state.trick.find((p) => p.seat === winSeat)!.card;
    const winners = legal.filter((c) => beats(c, best, led, active));
    if (winners.length) return { type: 'play', cardId: winners.reduce((a, b) => (cardStrength(b, led, active) < cardStrength(a, led, active) ? b : a)).id };
  }
  return { type: 'play', cardId: cheapest(legal).id };
}

/** Applies a bot's decision for whoever must act now (bidding, choosing or playing). */
export function botStep(state: GameState): Result<GameState> {
  if (state.phase === 'bidding') return placeBid(state, state.turn, botBid(state.hands[state.turn], state.bids));
  if (state.phase === 'choosing') {
    const b = state.bidder as Seat;
    return chooseRang(state, b, botHideCard(state.hands[b]).id);
  }
  if (state.phase === 'playing') {
    const a = botMove(state, state.turn);
    return a.type === 'reveal' ? reveal(state, state.turn) : playCard(state, state.turn, a.cardId);
  }
  return fail('The game is over.');
}

// ----------------------------------------------------------- player view

export interface PlayerView {
  seat: Seat;
  phase: Phase;
  dealer: Seat;
  hand: Card[];
  legalCardIds: string[];
  handCounts: number[];
  turn: Seat;
  bids: BidEntry[];
  minBid: number;
  bidder: Seat | null;
  bid: number | null;
  /** Known only to the bidder until revealed; null for everyone else. */
  rang: Suit | null;
  /** The bidder's own hidden card (bidder only). */
  hiddenCard: Card | null;
  hasHiddenCard: boolean;
  revealed: boolean;
  revealedBy: Seat | null;
  revealedAt: number | null;
  canReveal: boolean;
  trick: Play[];
  lastTrick: LastTrick | null;
  tricksPlayed: number;
  teamTricks: [number, number];
  pot: number;
  streak: StreakState | null;
  result: GameResult | null;
}

/** What one player may see: their own hand, public bids/tricks, and the rang only if they may know it. */
export function viewFor(state: GameState, seat: Seat): PlayerView {
  const hand = state.hands[seat];
  const myTurn = state.phase === 'playing' && state.turn === seat;
  const knowsRang = state.revealed || seat === state.bidder || state.phase === 'finished';
  return {
    seat,
    phase: state.phase,
    dealer: state.dealer,
    hand,
    legalCardIds: myTurn ? legalCards(hand, ledSuitOf(state)).map((c) => c.id) : [],
    handCounts: state.hands.map((h, s) => h.length + (s === state.bidder && state.hiddenCard ? 1 : 0)),
    turn: state.turn,
    bids: state.bids,
    minBid: minNextBid(state.bids),
    bidder: state.bidder,
    bid: state.bid,
    rang: knowsRang ? state.rang : null,
    hiddenCard: seat === state.bidder ? state.hiddenCard : null,
    hasHiddenCard: !!state.hiddenCard,
    revealed: state.revealed,
    revealedBy: state.revealedBy,
    revealedAt: state.revealedAt,
    canReveal: canReveal(state, seat),
    trick: state.trick,
    lastTrick: state.lastTrick,
    tricksPlayed: state.tricksPlayed,
    teamTricks: state.teamTricks,
    pot: state.pot,
    streak: state.streak,
    result: state.result,
  };
}
