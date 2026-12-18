// Browser reader vs research/billread.py on the same 60 receipts (fixtures written by tools/export_bill_model.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { money, rows, feat, predict, read, sumsUp } from '../billread.js';

const model = JSON.parse(readFileSync(new URL('../vendor/bill/bill_model.json', import.meta.url)));
const fx = JSON.parse(readFileSync(new URL('./parity_fixtures.json', import.meta.url)));

test('money() matches the research self-check', () => {
  const want = { '50.00': 50, '35.50': 35.5, '1,250.00': 1250, 'RM50.00': 50, '12.90': 12.9, '15,000': 15000, 'Rp 15.000': 15000, RM50: 50, '1.250,00': 1250, '$1,234.56': 1234.56, '1,234,567': 1234567, '150.000,-': 150000, 2: null, 12: null, x2: null, '012-3456789': null, '12/05/2026': null, abc: null, '(5.00)': 5, '-5.00': 5 };
  for (const [t, v] of Object.entries(want)) assert.equal(money(t), v, t);
});

test(`same features, probabilities, tags and bill as Python on ${fx.length} receipts`, () => {
  let tags = 0, bills = 0;
  for (const [k, c] of fx.entries()) {
    const { n, f } = feat(rows(c.words));
    assert.equal(f.length, c.feat.length, `receipt ${k}: number of prices`);
    f.forEach((row, i) => row.forEach((v, j) => assert.ok(Math.abs(v - c.feat[i][j]) < 1e-9, `receipt ${k} price ${i} feature ${model.features[j]}: ${v} vs ${c.feat[i][j]}`)));
    const prob = f.map((x) => predict(model, x));
    prob.forEach((p, i) => p.forEach((v, j) => assert.ok(Math.abs(v - c.prob[i][j]) < 1e-6, `receipt ${k} prob`)));
    const tag = prob.map((p) => p.indexOf(Math.max(...p)));
    assert.deepEqual(tag, c.tag); tags += tag.length;
    if (n.length) {
      const best = prob.reduce((b, p, i) => (p[2] > prob[b][2] ? i : b), 0);
      const bill = read(n, tag, Math.round(n[best].v * 100) / 100);
      assert.deepEqual(bill, c.bill, `receipt ${k} bill`);
      assert.equal(sumsUp(bill), c.sums_up, `receipt ${k} sums up`);
      bills++;
    }
  }
  console.log(`  parity: ${tags} tagged numbers and ${bills} bills identical`);
});
