// How a modifier group is read into the form and written back to the API.
// Run from inventory-ui/: node --experimental-strip-types --test node-tests/*.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dishGroupInput,
  emptyGroup,
  emptyOption,
  groupFromSaved,
  groupFromSet,
  groupPayload,
  groupProblem,
  printedExample,
  setsWithGroup,
} from '../src/lib/modifier-draft.ts';

const cookingStyle = {
  code: 'cooking_style', name: 'Cooking style', kind: 'preparation', is_required: true,
  min_selections: 1, max_selections: 1, options: [{ name: 'Dry fry' }, { name: 'Wet fry' }],
};

const saved = {
  id: 'g1', item_id: 'i1', name: 'Extras', kind: 'extra', min_selections: 0, max_selections: 3, is_required: false,
  options: [
    { id: 'o1', name: 'Honey', sku: 'HONEY', price_adjustment: 50, deduction_qty: 20, deduction_unit: 'g', is_default: false, is_active: true },
  ],
};

test('a ready-made group fills the form and can be saved as it is', () => {
  const draft = groupFromSet(cookingStyle);
  assert.equal(groupProblem(draft), null);
  const payload = groupPayload(draft);
  assert.equal(payload.kind, 'preparation');
  assert.deepEqual(payload.options.map((o) => [o.name, o.is_active, o.display_order]), [['Dry fry', true, 1], ['Wet fry', true, 2]]);
});

test('saving a group keeps the option ids and the amounts it takes from stock', () => {
  assert.deepEqual(groupPayload(groupFromSaved(saved)).options, [
    { id: 'o1', name: 'Honey', sku: 'HONEY', deduction_qty: 20, deduction_unit: 'g', price_adjustment: 50, is_default: false, is_active: true, display_order: 1 },
  ]);
});

test('a copy for other dishes leaves the option ids out', () => {
  assert.equal('id' in groupPayload(groupFromSaved(saved, true)).options[0], false);
});

test('a required group always needs one choice', () => {
  const draft = { ...groupFromSet(cookingStyle), min_selections: '0' };
  assert.equal(groupPayload(draft).min_selections, 1);
});

test('problems are named before anything is sent', () => {
  const option = (name: string, change = {}) => ({ ...emptyOption(), name, ...change });
  const group = (change = {}) => ({ ...emptyGroup(), kind: 'extra', name: 'Extras', ...change });
  assert.equal(groupProblem(emptyGroup()), 'Give the group a name');
  assert.equal(groupProblem(group()), 'Add at least one option');
  assert.equal(groupProblem(group({ options: [option('Honey'), option('honey ')] })), 'honey is in the list twice');
  assert.equal(groupProblem(group({ options: [option('Honey', { sku: 'HONEY', deduction_qty: '' })] })), 'Enter how much stock Honey takes');
  assert.equal(groupProblem(group({ kind: 'removal', options: [option('Onions', { sku: 'ONION', deduction_qty: '' })] })), null);
  assert.equal(
    groupProblem(group({ options: [option('Chips', { is_default: true }), option('Rice', { is_default: true })] })),
    'Only one option can be chosen beforehand',
  );
});

test('the new dish form sends the same group in its own words', () => {
  const input = dishGroupInput(groupFromSaved(saved, true));
  assert.equal(input.group_name, 'Extras');
  assert.equal(input.kind, 'extra');
  assert.deepEqual(input.options, [{ name: 'Honey', price_adjustment: 50, is_default: false, stock_sku: 'HONEY', deduction_qty: 20, deduction_unit: 'g' }]);
});

test('keeping a group adds it to the ready-made ones or replaces the one of that name', () => {
  const added = setsWithGroup([cookingStyle], groupFromSaved(saved, true));
  assert.deepEqual(added.map((s) => s.name), ['Cooking style', 'Extras']);
  assert.deepEqual(added[1].options, [{ name: 'Honey', sku: 'HONEY', deduction_qty: 20, deduction_unit: 'g', price_adjustment: 50 }]);
  const replaced = setsWithGroup([cookingStyle], { ...groupFromSet(cookingStyle), max_selections: '2' });
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].code, 'cooking_style');
  assert.equal(replaced[0].max_selections, 2);
});

test('the example shows the line as it is printed', () => {
  const named = (...names: string[]) => names.map((name) => ({ ...emptyOption(), name }));
  assert.equal(printedExample('With', { name: 'Side', kind: 'accompaniment', options: named('Chips', 'Kachumbari', 'Rice') }), 'With: Chips, Kachumbari');
  assert.equal(printedExample('', { name: 'Cooking style', kind: 'preparation', options: named('Wet fry') }), 'Wet fry');
  assert.equal(printedExample('', { name: 'Size', kind: 'choice', options: named('Large') }), 'Size: Large');
  assert.equal(printedExample('No', { name: 'Leave out', kind: 'removal', options: [] }), '');
});
