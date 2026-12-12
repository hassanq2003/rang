import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCard, type Result } from './rang.ts';
import { startThulla, playThulla, thullaBotStep, thullaLegalCards, thullaViewFor, highestOfLed, type ThullaState } from './thulla.ts';

const unwrap = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
function rng(seed = 1) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
const C = (id: string) => {
  const [rank, suit] = id.split('_');
  return makeCard(Number(rank) as Parameters<typeof makeCard>[0], suit as Parameters<typeof makeCard>[1]);
};
function state(hands: string[][], over: Partial<ThullaState> = {}): ThullaState {
  return {
    phase: 'playing', players: hands.length, hands: hands.map((h) => h.map(C)), turn: 0, trick: [],
    trickOrder: hands.map((_, i) => i).filter((i) => hands[i].length), firstTrick: false, lastTrick: null,
    tricksPlayed: 0, discarded: 0, finishOrder: [], result: null, ...over,
  };
}
const play = (s: ThullaState, moves: [number, string][]) => moves.reduce((g, [seat, id]) => unwrap(playThulla(g, seat, id)), s);

test('deal: all 52 cards, Ace of Spades holder leads it', () => {
  const s = startThulla(rng(3), 4);
  assert.equal(s.hands.flat().length, 52);
  assert.ok(s.hands[s.turn].some((c) => c.id === '14_spades'));
  assert.deepEqual(thullaLegalCards(s, s.turn).map((c) => c.id), ['14_spades']);
});

test('works for 3 to 8 players', () => {
  for (let n = 3; n <= 8; n++) assert.equal(startThulla(rng(n), n).hands.length, n);
  assert.throws(() => startThulla(rng(), 2));
});

test('must follow suit when possible', () => {
  const s = state([['5_clubs'], ['6_clubs', '9_hearts'], ['7_clubs'], ['8_clubs']]);
  const g = play(s, [[0, '5_clubs']]);
  assert.equal(playThulla(g, 1, '9_hearts').ok, false);
});

test('everyone follows: trick discarded, highest leads next', () => {
  const s = state([['5_clubs', '2_hearts'], ['13_clubs', '3_hearts'], ['7_clubs', '4_hearts'], ['8_clubs', '5_hearts']]);
  const g = play(s, [[0, '5_clubs'], [1, '13_clubs'], [2, '7_clubs'], [3, '8_clubs']]);
  assert.equal(g.lastTrick?.outcome, 'discard');
  assert.equal(g.discarded, 4);
  assert.equal(g.turn, 1);
  assert.deepEqual(g.hands.map((h) => h.length), [1, 1, 1, 1]);
});

test('thulla: trick stops, highest of led suit picks up all cards and leads', () => {
  const s = state([['5_clubs', '2_hearts'], ['13_clubs', '3_hearts'], ['9_hearts', '4_hearts'], ['8_clubs', '5_hearts']]);
  const g = play(s, [[0, '5_clubs'], [1, '13_clubs'], [2, '9_hearts']]);
  assert.equal(g.lastTrick?.outcome, 'thulla');
  assert.equal(g.lastTrick?.winner, 1);
  assert.equal(g.lastTrick?.thullaBy, 2);
  assert.deepEqual(g.hands.map((h) => h.length), [1, 4, 1, 2], 'seat 3 never played');
  assert.equal(g.turn, 1);
});

test('first trick (Ace of Spades) cannot be thulla\'d', () => {
  const s = state([['14_spades', '2_hearts'], ['3_hearts', '4_hearts'], ['2_spades', '5_hearts'], ['3_spades', '6_hearts']], { firstTrick: true });
  assert.equal(playThulla(s, 0, '2_hearts').ok, false, 'must lead the Ace of Spades');
  const g = play(s, [[0, '14_spades'], [1, '3_hearts'], [2, '2_spades'], [3, '3_spades']]);
  assert.equal(g.lastTrick?.outcome, 'discard');
  assert.equal(g.turn, 0);
});

test('empty hands are safe, skipped, and the last player holding cards loses', () => {
  const s = state([['5_clubs'], ['13_clubs'], ['7_clubs'], ['8_clubs', '2_hearts']]);
  const g = play(s, [[0, '5_clubs'], [1, '13_clubs'], [2, '7_clubs'], [3, '8_clubs']]);
  assert.equal(g.phase, 'finished');
  assert.deepEqual(g.result, { finishOrder: [0, 1, 2], loser: 3 });
});

test('winner with no cards left passes the lead clockwise', () => {
  const s = state([['5_clubs', '2_hearts'], ['13_clubs'], ['7_clubs', '3_hearts'], ['8_clubs', '4_hearts']]);
  const g = play(s, [[0, '5_clubs'], [1, '13_clubs'], [2, '7_clubs'], [3, '8_clubs']]);
  assert.equal(g.turn, 2);
  assert.deepEqual(g.trickOrder, [2, 3, 0]);
});

test('highest of led suit ignores off-suit cards', () => {
  assert.equal(highestOfLed([{ seat: 0, card: C('5_clubs') }, { seat: 1, card: C('14_hearts') }, { seat: 2, card: C('9_clubs') }]), 2);
});

test('view shows only your own hand', () => {
  const v = thullaViewFor(state([['5_clubs'], ['6_clubs'], ['7_clubs']]), 1);
  assert.deepEqual(v.hand.map((c) => c.id), ['6_clubs']);
  assert.deepEqual(v.handCounts, [1, 1, 1]);
});

test('bots finish whole games legally', () => {
  for (let seed = 1; seed <= 40; seed++) {
    let s = startThulla(rng(seed), 3 + (seed % 6));
    let steps = 0;
    while (s.phase !== 'finished') {
      s = unwrap(thullaBotStep(s));
      assert.ok(++steps < 5000, 'game must end');
    }
    const r = s.result!;
    assert.equal(r.finishOrder.length + (r.loser === null ? 0 : 1), s.players);
  }
});
