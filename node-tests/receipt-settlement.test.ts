// Pay on receipt: proration and the settlement preview shown in the goods receipt dialog.
// Run from the app folder: node --experimental-strip-types --test node-tests/*.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoSettleOn, prorateCents, receiptLineGross, settlementNeedsReference, settlementPreview } from '../src/lib/receipt-settlement.ts';

const cents = (vs: number[]) => vs.reduce((s, v) => s + Math.round(v * 100), 0);

test('prorated parts always add up to the amount, to the cent', () => {
  const cases: [number, number[]][] = [
    [100, [1, 1, 1]],
    [1000, [1160, 500, 333.33]],
    [0.01, [1, 1, 1]],
    [250.55, [100, 0, 300]],
    [99.99, [0.07, 0.07, 0.07, 0.07, 0.07, 0.07, 0.07]],
  ];
  for (const [amount, weights] of cases) {
    const parts = prorateCents(amount, weights);
    assert.equal(cents(parts), Math.round(amount * 100), `${amount} over ${weights}`);
    weights.forEach((w, i) => { if (w <= 0) assert.equal(parts[i], 0); });
  }
  assert.deepEqual(prorateCents(100, [1, 1, 1]), [33.34, 33.33, 33.33]);
  assert.deepEqual(prorateCents(0, [1, 2]), [0, 0]);
});

test('line gross adds VAT only when the price is without it', () => {
  assert.equal(receiptLineGross(10, 100, 16, false), 1160);
  assert.equal(receiptLineGross(10, 116, 16, true), 1160);
  assert.equal(receiptLineGross(3, 33.333), 100);
});

test('preview: ticked lines pay in full, the rest stays open', () => {
  const lines = [{ key: 'a', gross: 1160 }, { key: 'b', gross: 500.5 }];
  const p = settlementPreview(lines, 'lines', new Set(['b']), 0);
  assert.equal(p.paid, 500.5);
  assert.equal(p.total, 1660.5);
  assert.equal(p.remaining, 1160);
  assert.deepEqual(p.perLine, [0, 500.5]);
});

test('preview: an amount is spread by cost and capped at the receipt total', () => {
  const lines = [{ key: 'a', gross: 1160 }, { key: 'b', gross: 500 }, { key: 'c', gross: 333.33 }];
  const p = settlementPreview(lines, 'amount', new Set(), 1000);
  assert.equal(p.paid, 1000);
  assert.equal(cents(p.perLine), 100000);
  const over = settlementPreview(lines, 'amount', new Set(), 5000);
  assert.equal(over.paid, 1993.33);
  assert.equal(over.remaining, 0);
});

test('references are required for M-PESA by hand and bank payments, not cash', () => {
  assert.equal(settlementNeedsReference('mpesa_manual'), true);
  assert.equal(settlementNeedsReference('bank_transfer'), true);
  assert.equal(settlementNeedsReference('cash'), false);
});

test('pay on receipt is on unless the tenant turned it off', () => {
  assert.equal(autoSettleOn(undefined), true);
  assert.equal(autoSettleOn(null), true);
  assert.equal(autoSettleOn({}), true);
  assert.equal(autoSettleOn({ auto_settle_on_receipt: true }), true);
  assert.equal(autoSettleOn({ auto_settle_on_receipt: false }), false);
});
