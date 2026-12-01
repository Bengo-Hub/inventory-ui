// Receipt cost preview with an order unit that differs from the stock unit.
// Run from the app folder: node --experimental-strip-types --test node-tests/*.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receiptCostPreview } from '../src/lib/receipt-cost.ts';

test('kg ordered, g stocked: receipt converts before blending', () => {
  // 1000 g on hand at 0.10 per g; 2 kg received at 120 per kg (0.12 per g).
  const p = receiptCostPreview({ method: 'wavg', onHand: 1000, currentCost: 0.1, receivedQty: 2, receiptCost: 120, stockUnitsPerUnit: 1000, sellingPrice: 0.3 });
  assert.ok(p);
  assert.equal(p.receiptCost, 0.12);
  assert.equal(p.resultingCost, 0.1133);
  assert.ok(p.marginPct! > 0);
});

test('same unit: factor missing behaves as before', () => {
  const p = receiptCostPreview({ method: 'wavg', onHand: 10, currentCost: 100, receivedQty: 10, receiptCost: 120 });
  assert.ok(p);
  assert.equal(p.resultingCost, 110);
});

test('fifo keeps the converted receipt cost', () => {
  const p = receiptCostPreview({ method: 'fifo', onHand: 5, currentCost: 0.5, receivedQty: 1, receiptCost: 1000, stockUnitsPerUnit: 1000 });
  assert.ok(p);
  assert.equal(p.resultingCost, 1);
});

test('unchanged cost per stock unit gives no preview', () => {
  assert.equal(receiptCostPreview({ method: 'wavg', onHand: 5, currentCost: 0.12, receivedQty: 1, receiptCost: 120, stockUnitsPerUnit: 1000 }), null);
});
