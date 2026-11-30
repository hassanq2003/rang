import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeCard, createDeck, trickWinner, validatePlay, startGame, placeBid, chooseRang, reveal, canReveal, playCard,
  computeResult, botStep, viewFor, teamOf, partnerOf, minNextBid,
  type GameState, type Seat, type Play, type Result,
} from './rang.ts';

const unwrap = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const p = (seat: Seat, rank: Parameters<typeof makeCard>[0], suit: Parameters<typeof makeCard>[1]): Play => ({ seat, card: makeCard(rank, suit) });

/** Seeded RNG so games are reproducible. */
function rng(seed = 1) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** A game in the playing phase with chosen hands (bidder 0, rang hearts hidden, not yet revealed). */
function playing(hands: GameState['hands'], over: Partial<GameState> = {}): GameState {
  return {
    ...startGame(rng(), 3),
    phase: 'playing', stock: [], hands, turn: 0, bids: [], bidder: 0, bid: 8, rang: 'hearts',
    hiddenCard: makeCard(2, 'hearts'), ...over,
  };
}

test('deck has 52 unique cards', () => {
  const ids = new Set(createDeck().map((c) => c.id));
  assert.equal(ids.size, 52);
});

test('teams: partners sit opposite', () => {
  assert.equal(partnerOf(0), 2);
  assert.equal(partnerOf(1), 3);
  assert.equal(teamOf(0), teamOf(2));
  assert.notEqual(teamOf(0), teamOf(1));
});

test('start deals 5 each and bidding starts left of the dealer', () => {
  const s = startGame(rng(), 2);
  assert.equal(s.phase, 'bidding');
  assert.deepEqual(s.hands.map((h) => h.length), [5, 5, 5, 5]);
  assert.equal(s.stock.length, 32);
  assert.equal(s.turn, 3);
});

test('bids must be 8–13 and higher than the current bid', () => {
  let s = startGame(rng(), 3); // seat 0 bids first
  assert.equal(placeBid(s, 0, 7).ok, false);
  assert.equal(placeBid(s, 0, 14).ok, false);
  assert.equal(placeBid(s, 1, 8).ok, false, 'not your turn');
  s = unwrap(placeBid(s, 0, 9));
  assert.equal(minNextBid(s.bids), 10);
  assert.equal(placeBid(s, 1, 9).ok, false);
  s = unwrap(placeBid(s, 1, 'pass'));
  s = unwrap(placeBid(s, 2, 11));
  s = unwrap(placeBid(s, 3, 'pass'));
  assert.equal(s.phase, 'choosing');
  assert.equal(s.bidder, 2);
  assert.equal(s.bid, 11);
  assert.equal(s.turn, 2);
});

test('if all four pass, the first player becomes bidder with 8', () => {
  let s = startGame(rng(), 1);
  for (const seat of [2, 3, 0, 1] as Seat[]) s = unwrap(placeBid(s, seat, 'pass'));
  assert.equal(s.bidder, 2);
  assert.equal(s.bid, 8);
});

test('choosing hides a card, sets the rang and deals to 13', () => {
  let s = startGame(rng(), 3);
  for (const seat of [0, 1, 2, 3] as Seat[]) s = unwrap(placeBid(s, seat, seat === 1 ? 8 : 'pass'));
  const hidden = s.hands[1][0];
  assert.equal(chooseRang(s, 0, hidden.id).ok, false, 'only the bidder chooses');
  s = unwrap(chooseRang(s, 1, hidden.id));
  assert.equal(s.phase, 'playing');
  assert.equal(s.rang, hidden.suit);
  assert.equal(s.hiddenCard?.id, hidden.id);
  assert.deepEqual(s.hands.map((h) => h.length), [13, 12, 13, 13]);
  assert.equal(s.stock.length, 0);
  assert.equal(s.turn, 1, 'bidder leads');
  const all = new Set([...s.hands.flat(), hidden].map((c) => c.id));
  assert.equal(all.size, 52);
});

test('hidden rang: highest of the led suit wins', () => {
  const plays = [p(0, 10, 'clubs'), p(1, 2, 'hearts'), p(2, 14, 'clubs'), p(3, 14, 'spades')];
  assert.equal(trickWinner(plays, null), 2);
});

test('revealed rang: any rang beats other suits, even 2 over Ace', () => {
  const plays = [p(0, 14, 'clubs'), p(1, 2, 'hearts'), p(2, 13, 'clubs'), p(3, 5, 'spades')];
  assert.equal(trickWinner(plays, 'hearts'), 1);
  const two = [p(0, 14, 'clubs'), p(1, 2, 'hearts'), p(2, 3, 'hearts'), p(3, 5, 'spades')];
  assert.equal(trickWinner(two, 'hearts'), 2, 'highest rang wins');
});

test('must follow suit when possible, otherwise any card', () => {
  const hand = [makeCard(5, 'clubs'), makeCard(9, 'hearts')];
  assert.equal(validatePlay(hand, hand[1], 'clubs').ok, false);
  assert.equal(validatePlay(hand, hand[0], 'clubs').ok, true);
  assert.equal(validatePlay(hand, hand[1], 'spades').ok, true);
});

test('reveal: bidder any time, others only when void in the led suit on their turn', () => {
  let s = playing([[makeCard(5, 'clubs')], [makeCard(6, 'spades')], [makeCard(7, 'clubs')], [makeCard(8, 'clubs')]]);
  assert.equal(canReveal(s, 0), true);
  assert.equal(canReveal(s, 1), false, 'no trick led yet');
  s = unwrap(playCard(s, 0, '5_clubs'));
  assert.equal(canReveal(s, 1), true, 'seat 1 has no clubs');
  assert.equal(canReveal(s, 2), false, 'not their turn');
  s = unwrap(reveal(s, 1));
  assert.equal(s.revealed, true);
  assert.equal(s.revealedBy, 1);
  assert.equal(s.hiddenCard, null);
  assert.ok(s.hands[0].some((c) => c.id === '2_hearts'), 'hidden card returns to the bidder');
});

test('player who can follow suit cannot reveal', () => {
  let s = playing([[makeCard(5, 'clubs')], [makeCard(6, 'clubs')], [makeCard(7, 'clubs')], [makeCard(8, 'clubs')]]);
  s = unwrap(playCard(s, 0, '5_clubs'));
  assert.equal(reveal(s, 1).ok, false);
});

test('bidder cannot play the hidden card before revealing', () => {
  const s = playing([[makeCard(5, 'clubs')], [], [], []]);
  assert.equal(playCard(s, 0, '2_hearts').ok, false);
});

test('before reveal each trick goes straight to the winning team', () => {
  let s = playing([[makeCard(5, 'clubs')], [makeCard(14, 'clubs')], [makeCard(7, 'clubs')], [makeCard(8, 'clubs')]]);
  for (const [seat, id] of [[0, '5_clubs'], [1, '14_clubs'], [2, '7_clubs'], [3, '8_clubs']] as [Seat, string][]) s = unwrap(playCard(s, seat, id));
  assert.deepEqual(s.teamTricks, [0, 1]);
  assert.equal(s.pot, 0);
  assert.equal(s.lastTrick?.to, 'team');
  assert.equal(s.turn, 1, 'winner leads');
});

test('after reveal tricks pile in the middle until the same player wins twice in a row', () => {
  const C = (r: Parameters<typeof makeCard>[0]) => makeCard(r, 'clubs');
  let s = playing(
    [[C(2), C(3), C(4)], [C(14), C(13), C(5)], [C(6), C(7), C(8)], [C(9), C(10), C(11)]],
    { revealed: true, hiddenCard: null, revealedBy: 0, revealedAt: 0 },
  );
  const trick = (ids: [Seat, string][]) => { for (const [seat, id] of ids) s = unwrap(playCard(s, seat, id)); };
  trick([[0, '2_clubs'], [1, '5_clubs'], [2, '6_clubs'], [3, '9_clubs']]); // seat 3 wins
  assert.equal(s.pot, 1);
  assert.deepEqual(s.teamTricks, [0, 0]);
  trick([[3, '10_clubs'], [0, '3_clubs'], [1, '14_clubs'], [2, '7_clubs']]); // seat 1 wins: streak broken
  assert.equal(s.pot, 2);
  assert.equal(s.lastTrick?.collected, null);
  trick([[1, '13_clubs'], [2, '8_clubs'], [3, '11_clubs'], [0, '4_clubs']]); // seat 1 again: collects
  assert.equal(s.pot, 0);
  assert.deepEqual(s.teamTricks, [0, 3]);
  assert.deepEqual(s.lastTrick?.collected, { team: 1, tricks: 3 });
});

test('winning: bidding team needs at least its bid', () => {
  assert.equal(computeResult({ bid: 8, bidder: 0, teamTricks: [8, 5], pot: 0 }).winner, 0);
  assert.equal(computeResult({ bid: 9, bidder: 0, teamTricks: [8, 3], pot: 2 }).winner, 1);
  assert.equal(computeResult({ bid: 9, bidder: 3, teamTricks: [4, 9], pot: 0 }).winner, 1);
});

test('views hide the rang from everyone but the bidder until revealed', () => {
  const s = playing([[makeCard(5, 'clubs')], [makeCard(6, 'spades')], [], []]);
  assert.equal(viewFor(s, 0).rang, 'hearts');
  assert.equal(viewFor(s, 0).hiddenCard?.id, '2_hearts');
  assert.equal(viewFor(s, 2).rang, null, 'not even the partner');
  assert.equal(viewFor(s, 2).hiddenCard, null);
  assert.equal(viewFor({ ...s, revealed: true }, 2).rang, 'hearts');
  assert.deepEqual(viewFor(s, 1).hand.map((c) => c.id), ['6_spades']);
});

test('bots finish whole games legally with 13 tricks accounted for', () => {
  for (let seed = 1; seed <= 40; seed++) {
    let s = startGame(rng(seed));
    let steps = 0;
    while (s.phase !== 'finished') {
      s = unwrap(botStep(s));
      assert.ok(++steps < 200, 'game must end');
    }
    const r = s.result!;
    assert.equal(r.tricks[0] + r.tricks[1] + r.uncollected, 13);
    assert.ok(r.bid >= 8 && r.bid <= 13);
    assert.equal(r.winner, r.tricks[r.biddingTeam] >= r.bid ? r.biddingTeam : 1 - r.biddingTeam);
  }
});
