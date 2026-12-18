// Run: node --test (in app/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { toSen, rm, gap, view, give, replay, encode, decode, matchFor, finishFor, setCurrency, checkout, quote } from './bill.js';
import { appeal } from './appeals.js';

const bill = { total: 5000, lines: [{ id: 'a', sen: 3500 }, { id: 'b', sen: 1500 }] };
const matched = { ...bill, match: { sen: 1000 } };
const g = (id, line, sen, by = 'you') => ({ id, line, sen, by });

test('typed amounts become whole sen', () => {
  const want = { 15: 1500, '15.5': 1550, '15.05': 1505, 'RM 15': 1500, '1,250.00': 125000, '0.29': 29, 1.15: 115,
    0: null, '0.00': null, '-5': null, '1,50': null, 1.005: null, '1e3': null, '': null, abc: null };
  for (const [text, sen] of Object.entries(want)) assert.equal(toSen(text), sen, text);
  assert.deepEqual([1500, 1550, 1, 125000].map(rm), ['RM15', 'RM15.50', 'RM0.01', 'RM1,250']);
});

test('lines are open, part paid or paid', () => {
  const v = view(bill, give(bill, give(bill, [], g('1', 'a', 3500)).gifts, g('2', 'b', 500)).gifts);
  assert.deepEqual(v.lines.map((l) => l.state), ['paid', 'part']);
  assert.equal(v.left, 1000);
});

test('suggests the smallest gift that finishes a line, first line on a tie', () => {
  assert.equal(view(bill, []).next.id, 'b');
  assert.equal(view(bill, give(bill, [], g('1', 'a', 2500)).gifts).next.id, 'a');
  assert.equal(view(bill, give(bill, [], g('1', 'a', 2000)).gifts).next.id, 'a');
});

test('overpayment is refused and changes nothing', () => {
  const r = give(bill, [], g('1', 'b', 1501));
  assert.equal(r.error, 'too-much');
  assert.deepEqual(r.gifts, []);
});

test('two people finishing one line: the second is told, not charged', () => {
  const first = give(bill, [], g('1', 'b', 1500));
  const second = give(bill, first.gifts, g('2', 'b', 1500, 'friend'));
  assert.equal(second.error, 'line-done');
  assert.equal(view(bill, second.gifts).left, 3500);
});

test('RM0.01 left can be paid, and nothing more', () => {
  const gifts = replay(bill, [], [g('1', 'a', 3500), g('2', 'b', 1499)], []).gifts;
  assert.equal(view(bill, gifts).left, 1);
  assert.equal(give(bill, gifts, g('3', 'b', 2)).error, 'too-much');
  const r = give(bill, gifts, g('3', 'b', 1));
  assert.equal(r.error, null);
  assert.equal(view(bill, r.gifts).done, true);
  assert.equal(give(bill, r.gifts, g('4', 'b', 1)).error, 'line-done');
});

test('RM0.01 left with a match: the gift pays it alone', () => {
  const gifts = replay(matched, [g('0', 'b', 1499)], [], []).gifts;
  assert.equal(finishFor(1, view(matched, gifts).pool), 1);
  const r = give(matched, gifts, g('1', 'b', 1));
  assert.equal(r.match, 0);
  assert.equal(view(matched, r.gifts).lines[1].state, 'paid');
});

test('a repeated tap on Pay counts once', () => {
  const r = give(bill, give(bill, [], g('1', 'b', 500)).gifts, g('1', 'b', 500));
  assert.equal(r.error, 'repeat');
  assert.equal(view(bill, r.gifts).left, 4500);
});

test('a bill that does not add up takes no gifts', () => {
  const wrong = { ...bill, total: 6000 };
  assert.equal(gap(wrong), -1000);
  assert.equal(give(wrong, [], g('1', 'b', 500)).error, 'bill-wrong');
});

test('the 1:1 match doubles a gift but never pushes a line past its price', () => {
  assert.equal(matchFor(500, 1500, 1000), 500);
  const r = give(matched, [], g('1', 'b', 1000));
  assert.equal(r.match, 500);
  assert.equal(view(matched, r.gifts).lines[1].left, 0);
  assert.equal(view(matched, []).lines[1].finish, 750);
});

test('an empty match pool: gifts count once and the finish amount is the full remainder', () => {
  let gifts = give(matched, [], g('1', 'a', 1000)).gifts; // uses the whole RM10 pool
  assert.equal(view(matched, gifts).pool, 0);
  const r = give(matched, gifts, g('2', 'b', 500));
  assert.equal(r.match, 0);
  assert.equal(view(matched, r.gifts).lines[1].finish, 1000);
  assert.equal(view({ ...bill, match: { sen: 0 } }, []).lines[1].finish, 1500);
});

test('a pool that is nearly empty adds what it has left', () => {
  const gifts = give(matched, [], g('1', 'a', 800)).gifts;
  const r = give(matched, gifts, g('2', 'b', 600));
  assert.equal(r.match, 200);
  assert.equal(view(matched, r.gifts).pool, 0);
});

test('share links carry line and amount only, never pet names', () => {
  const gifts = give(bill, [], { ...g('1', 'b', 500), pet: 'Luna' }).gifts;
  assert.equal(gifts[0].pet, 'Luna');
  assert.equal(encode(gifts), 'b.500');
  assert.doesNotMatch(encode(gifts), /Luna/);
  assert.deepEqual(decode(bill, 'b.500_a.100'), [{ id: 'friend-0', line: 'b', sen: 500 }, { id: 'friend-1', line: 'a', sen: 100 }]);
});

test('a broken share link is refused whole; amounts too big are dropped on replay', () => {
  for (const bad of ['zzz', 'b.500_', '<script>', 'b.-5', 'b.0', 'c.500', 'b.5.5', 'x'.repeat(2000), Array(61).fill('b.1').join('_'), 42])
    assert.equal(decode(bill, bad), null, String(bad).slice(0, 20));
  assert.deepEqual(decode(bill, ''), []);
  const { gifts } = replay(bill, [], decode(bill, 'b.1000_b.1000'), []);
  assert.equal(view(bill, gifts).lines[1].paid, 1000);
});

test('own earlier gifts that no longer fit after a friend paid are dropped and counted', () => {
  const r = replay(bill, [], [g('f', 'b', 1500)], [g('1', 'b', 500), g('2', 'a', 500)]);
  assert.equal(r.dropped, 1);
  assert.equal(view(bill, r.gifts).left, 3000);
});

test('damaged saved gifts are dropped, good ones kept', () => {
  const saved = [null, 'x', g('1', 'zzz', 100), g('2', 'b', 1.5), g('3', 'b', -5), g('4', 'b', 500), g('5', 'b', 99999), { ...g('6', 'b', 1), by: 'sponsor' }];
  const { gifts } = replay(bill, [], [], saved);
  assert.deepEqual(gifts.map((x) => [x.id, x.by]), [['4', 'you'], ['6', 'you']]);
  for (const bad of [null, 7, {}]) assert.deepEqual(replay(bill, [], bad, bad).gifts, []);
});

test('the example appeals add up and their starting gifts are valid', () => {
  for (const id of ['milo', 'comel']) {
    const a = appeal(id);
    assert.equal(gap(a), 0, id);
    assert.equal(replay(a, a.start, [], []).gifts.length, a.start.length, id);
  }
});

test('other currencies: smallest units, local style, no more decimals than the currency has', () => {
  try {
    setCurrency('IDR');
    assert.equal(toSen('15000'), 15000); assert.equal(toSen('15000.5'), null);
    assert.match(rm(1500000), /^Rp\s?1\.500\.000$/);
    setCurrency('SGD');
    assert.equal(toSen('S$12.50'.replace('S', '')), 1250);
    assert.equal(rm(1500), '$15'); assert.equal(rm(1550), '$15.50');
    setCurrency('JPY');
    assert.equal(toSen('1,200'), 1200); assert.equal(toSen('1.5'), null);
  } finally { setCurrency('MYR'); }
  assert.equal(rm(1550), 'RM15.50');
});

test('a checkout pays several lines in one go, the match line by line until the pool runs out', () => {
  const b3 = { total: 6000, match: { sen: 1000 }, lines: [{ id: 'a', sen: 1000 }, { id: 'b', sen: 2000 }, { id: 'c', sen: 3000 }] };
  const q = quote(b3, [], ['a', 'b', 'c']);
  assert.deepEqual(q.parts.map((p) => [p.line, p.sen, p.match]), [['a', 500, 500], ['b', 1500, 500], ['c', 3000, 0]]);
  assert.deepEqual([q.you, q.sponsor], [5000, 1000]);
  const r = checkout(b3, [], q.parts.map((p, i) => ({ id: `g${i}`, line: p.line, sen: p.sen, by: 'you' })));
  assert.equal(r.error, null); assert.equal(r.match, 1000);
  assert.equal(view(b3, r.gifts).done, true);
});

test('a checkout is all or nothing: one line just taken refuses the whole checkout', () => {
  const taken = give(bill, [], g('x', 'b', 1500, 'friend')).gifts;
  const r = checkout(bill, taken, [g('1', 'a', 3500), g('2', 'b', 1500)]);
  assert.equal(r.error, 'line-done'); assert.equal(r.line, 'b');
  assert.equal(r.gifts, taken);
  assert.equal(view(bill, r.gifts).lines[0].paid, 0);
  assert.equal(checkout(bill, [], [g('1', 'a', 100), g('2', 'a', 100)]).error, 'bad-gift'); // the same line twice
  assert.equal(quote(bill, taken, ['a', 'b']), null);
});
