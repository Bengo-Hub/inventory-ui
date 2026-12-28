// Reorder suggestions to purchase orders: one order per supplier, in the unit the item is bought in.
// Run from inventory-ui/: node --experimental-strip-types --test node-tests/*.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupBySupplier } from '../src/lib/po-prefill.ts';
import { stockToOrderQuantity } from '../src/lib/units/convert.ts';

test('suggestions are split by supplier, most items first, no supplier last', () => {
  const groups = groupBySupplier([
    { sku: 'A' },
    { sku: 'B' },
    { sku: 'C', preferred_supplier_id: 's1', preferred_supplier_name: 'Mill' },
    { sku: 'D', preferred_supplier_id: 's2', preferred_supplier_name: 'Dairy' },
    { sku: 'E', preferred_supplier_id: 's2', preferred_supplier_name: 'Dairy' },
  ]);
  assert.deepEqual(groups.map((g) => [g.name, g.rows.map((r) => r.sku).join('')]), [['Dairy', 'DE'], ['Mill', 'C'], ['No preferred supplier', 'AB']]);
  assert.deepEqual(groupBySupplier([]), []);
});

test('stock grams are ordered as kilograms, never as the same number of kilograms', () => {
  const flour = { base_unit: 'g' };
  assert.equal(stockToOrderQuantity(flour, 5000, 'kg'), 5);
  assert.equal(stockToOrderQuantity(flour, 1100, 'kg'), 1.1);
  assert.equal(stockToOrderQuantity(flour, 5301, 'kg'), 5.31);
  assert.equal(stockToOrderQuantity(flour, 5000, 'g'), 5000);
});

test('whole pieces are rounded up', () => {
  assert.equal(stockToOrderQuantity({ base_unit: 'pc' }, 13, 'dozen'), 2);
  assert.equal(stockToOrderQuantity({ base_unit: 'btl' }, 7, 'btl'), 7);
});

test('a bottle stocked by piece can be ordered in litres, a box of unknown size cannot', () => {
  assert.equal(stockToOrderQuantity({ base_unit: 'pc', unit_content_qty: 750, unit_content_uom: 'ml' }, 4, 'l'), 3);
  assert.equal(stockToOrderQuantity({ base_unit: 'pc' }, 48, 'box'), null);
});
