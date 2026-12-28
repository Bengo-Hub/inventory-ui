// Issuing and ordering an approved requisition.
// Run from inventory-ui/: node --experimental-strip-types --test node-tests/*.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fulfilModes, issueSummary, lineName, lineQuantity } from '../src/lib/requisition-fulfilment.ts';

test('only an approved requisition can be fulfilled, and only catalogue goods come from stock', () => {
  assert.deepEqual(fulfilModes({ status: 'approved', request_type: 'inventory' }), ['issue', 'order']);
  assert.deepEqual(fulfilModes({ status: 'approved', request_type: 'external_item' }), ['order']);
  assert.deepEqual(fulfilModes({ status: 'approved', request_type: 'service' }), ['order']);
  for (const status of ['draft', 'submitted', 'procurement_review', 'rejected', 'ordered', 'completed'] as const) {
    assert.deepEqual(fulfilModes({ status, request_type: 'inventory' }), []);
  }
});

test('a line shows its item, else what was typed, and the approved quantity', () => {
  assert.equal(lineName({ item_type: 'inventory', quantity: 1, item_name: 'Rice', description: 'x' }), 'Rice');
  assert.equal(lineName({ item_type: 'service', quantity: 1, service_description: 'Paint the hall' }), 'Paint the hall');
  assert.equal(lineQuantity({ item_type: 'inventory', quantity: 5, approved_quantity: 2 }), 2);
  assert.equal(lineQuantity({ item_type: 'inventory', quantity: 5 }), 5);
});

test('the result says whether all, some or none left stock', () => {
  const res = (issued: number, completed: boolean, errors: number) => ({
    requisition_id: 'r', issued, total: 2, completed, status: 'approved' as const,
    lines: [0, 1].map((i) => ({ line_id: `${i}`, quantity: 1, issued: i >= errors, error: i < errors ? 'only 0 available' : undefined })),
  });
  assert.deepEqual(issueSummary(res(2, true, 0)), { ok: true, message: 'All goods issued' });
  assert.equal(issueSummary(res(1, false, 1)).message, '1 line could not be issued. The rest left stock.');
  assert.deepEqual(issueSummary(res(0, false, 2)), { ok: false, message: 'Nothing could be issued from this warehouse' });
});
