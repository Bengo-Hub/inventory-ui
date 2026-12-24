// The "Sold loose from a pack" link in item metadata and the item form's metadata merge.
// Run from inventory-ui/: node --experimental-strip-types --test node-tests/*.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakBulkFromMetadata, breakBulkToMetadata, mergeFormMetadata } from '../src/lib/break-bulk.ts';

test('a valid link is read and saved without the display name', () => {
  const link = breakBulkFromMetadata({ break_bulk: { parent_item_id: 'p1', parent_sku: 'BOX-24', units_per_parent: 24 } });
  assert.deepEqual(link, { parent_item_id: 'p1', parent_sku: 'BOX-24', parent_name: undefined, units_per_parent: 24 });
  assert.deepEqual(breakBulkToMetadata({ ...link!, parent_name: 'Box of 24' }), { parent_item_id: 'p1', parent_sku: 'BOX-24', units_per_parent: 24 });
});

test('bad links are ignored', () => {
  assert.equal(breakBulkFromMetadata(null), null);
  assert.equal(breakBulkFromMetadata({ break_bulk: [] }), null);
  assert.equal(breakBulkFromMetadata({ break_bulk: { parent_item_id: 'p1', units_per_parent: 1 } }), null);
  assert.equal(breakBulkFromMetadata({ break_bulk: { units_per_parent: 12 } }), null);
  assert.equal(breakBulkToMetadata({ parent_item_id: 'p1', parent_sku: 'X', units_per_parent: 0 }), undefined);
});

test('the form keeps keys it does not own and replaces the ones it does', () => {
  const existing = { variant_of: 'parent', tax_code_source: 'manual', ticket_tiers: [{ name: 'old' }], break_bulk: { parent_item_id: 'old' } };
  const out = mergeFormMetadata(existing, ['ticket_tiers', 'break_bulk'], { break_bulk: undefined, ticket_tiers: [{ name: 'new' }] });
  assert.deepEqual(out, { variant_of: 'parent', tax_code_source: 'manual', ticket_tiers: [{ name: 'new' }] });
  assert.deepEqual(existing.ticket_tiers, [{ name: 'old' }], 'the original metadata is not mutated');
});
