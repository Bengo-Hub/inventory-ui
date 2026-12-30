/**
 * A modifier group while it is being edited, shared by the Modifiers page and the new dish wizard,
 * and how it is read from and written to the API. Number fields stay text until they are saved, so
 * a half typed amount is never lost.
 */

import type {
  ModifierGroup,
  ModifierGroupPayload,
  ModifierOptionPayload,
  ModifierSet,
} from './api/modifiers';

export interface OptionDraft {
  /** Set for an option that is already saved, so it keeps its id. */
  id?: string;
  name: string;
  /** SKU of the linked item whose stock moves when the option is chosen. */
  sku: string;
  /** Name of the linked item, only for display. */
  linked_name: string;
  price_adjustment: string;
  /** How much of the linked item one choice takes, in `deduction_unit`. */
  deduction_qty: string;
  /** Empty means the item's own stock unit. */
  deduction_unit: string;
  is_default: boolean;
  is_active: boolean;
}

export interface GroupDraft {
  /** One of the kinds in the modifier setup. Empty until somebody chooses. */
  kind: string;
  name: string;
  is_required: boolean;
  min_selections: string;
  max_selections: string;
  options: OptionDraft[];
}

/** Options of this kind keep the linked ingredient in stock instead of taking it out. */
export const REMOVAL = 'removal';

const number = (value: string, fallback: number): number => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
};

export function emptyOption(): OptionDraft {
  return {
    name: '', sku: '', linked_name: '', price_adjustment: '0',
    deduction_qty: '1', deduction_unit: '', is_default: false, is_active: true,
  };
}

export function emptyGroup(): GroupDraft {
  return { kind: '', name: '', is_required: false, min_selections: '0', max_selections: '1', options: [] };
}

/** A new group filled in from a ready-made one. */
export function groupFromSet(set: ModifierSet): GroupDraft {
  return {
    kind: set.kind,
    name: set.name,
    is_required: set.is_required,
    min_selections: String(set.min_selections),
    max_selections: String(set.max_selections),
    options: set.options.map((o) => ({
      ...emptyOption(),
      name: o.name,
      sku: o.sku ?? '',
      price_adjustment: String(o.price_adjustment ?? 0),
      deduction_qty: String(o.deduction_qty || 1),
      deduction_unit: o.deduction_unit ?? '',
      is_default: o.is_default ?? false,
    })),
  };
}

/** The draft of a saved group. `copy` leaves the option ids out, for adding it to other dishes. */
export function groupFromSaved(group: ModifierGroup, copy = false): GroupDraft {
  return {
    kind: group.kind ?? '',
    name: group.name,
    is_required: group.is_required,
    min_selections: String(group.min_selections),
    max_selections: String(group.max_selections),
    options: (group.options ?? []).map((o) => ({
      ...(o.id && !copy ? { id: o.id } : {}),
      name: o.name,
      sku: o.sku ?? '',
      linked_name: '',
      price_adjustment: String(o.price_adjustment),
      deduction_qty: String(o.deduction_qty || 1),
      deduction_unit: o.deduction_unit ?? '',
      is_default: o.is_default,
      is_active: o.is_active,
    })),
  };
}

/** What is wrong with the draft, in words for the person filling it in, or null when it can be saved. */
export function groupProblem(draft: GroupDraft): string | null {
  if (!draft.name.trim()) return 'Give the group a name';
  const named = draft.options.filter((o) => o.name.trim());
  if (named.length === 0) return 'Add at least one option';
  const names = new Set<string>();
  for (const o of named) {
    const key = o.name.trim().toLowerCase();
    if (names.has(key)) return `${o.name.trim()} is in the list twice`;
    names.add(key);
    if (o.sku && draft.kind !== REMOVAL && number(o.deduction_qty, 0) <= 0) {
      return `Enter how much stock ${o.name.trim()} takes`;
    }
  }
  const { max_selections, min_selections } = limits(draft);
  if (min_selections > max_selections) return 'The least number of choices is higher than the most';
  if (named.filter((o) => o.is_default).length > max_selections) {
    return max_selections === 1
      ? 'Only one option can be chosen beforehand'
      : `At most ${max_selections} options can be chosen beforehand`;
  }
  return null;
}

/** A required group needs at least one choice, and at least one choice is always possible. */
function limits(draft: GroupDraft): { min_selections: number; max_selections: number } {
  const min = Math.max(0, Math.round(number(draft.min_selections, 0)));
  return {
    min_selections: draft.is_required ? Math.max(1, min) : min,
    max_selections: Math.max(1, Math.round(number(draft.max_selections, 1))),
  };
}

function optionPayload(o: OptionDraft, index: number): ModifierOptionPayload {
  const sku = o.sku.trim();
  const unit = o.deduction_unit.trim();
  return {
    ...(o.id ? { id: o.id } : {}),
    name: o.name.trim(),
    ...(sku ? { sku, deduction_qty: number(o.deduction_qty, 1) || 1, ...(unit ? { deduction_unit: unit } : {}) } : {}),
    price_adjustment: number(o.price_adjustment, 0),
    is_default: o.is_default,
    is_active: o.is_active,
    display_order: index + 1,
  };
}

/** The group as the modifier API takes it. */
export function groupPayload(draft: GroupDraft): ModifierGroupPayload {
  return {
    name: draft.name.trim(),
    ...(draft.kind ? { kind: draft.kind } : {}),
    is_required: draft.is_required,
    ...limits(draft),
    options: draft.options.filter((o) => o.name.trim()).map(optionPayload),
  };
}

/** The group as the new dish API takes it. */
export function dishGroupInput(draft: GroupDraft) {
  const { name, options, ...group } = groupPayload(draft);
  return {
    ...group,
    group_name: name,
    options: options.map((o) => ({
      name: o.name,
      price_adjustment: o.price_adjustment,
      is_default: o.is_default,
      ...(o.sku ? { stock_sku: o.sku, deduction_qty: o.deduction_qty } : {}),
      ...(o.deduction_unit ? { deduction_unit: o.deduction_unit } : {}),
    })),
  };
}

/** The company's ready-made groups with this draft added. One of the same name is replaced. */
export function setsWithGroup(sets: ModifierSet[], draft: GroupDraft): ModifierSet[] {
  const { name, options, is_required, min_selections, max_selections } = groupPayload(draft);
  const same = (s: ModifierSet) => s.name.trim().toLowerCase() === name.toLowerCase();
  const added: ModifierSet = {
    code: sets.find(same)?.code ?? '',
    name,
    kind: draft.kind,
    is_required,
    min_selections,
    max_selections,
    options: options.map((o) => ({
      name: o.name,
      ...(o.sku ? { sku: o.sku, deduction_qty: o.deduction_qty } : {}),
      ...(o.deduction_unit ? { deduction_unit: o.deduction_unit } : {}),
      ...(o.price_adjustment ? { price_adjustment: o.price_adjustment } : {}),
      ...(o.is_default ? { is_default: true } : {}),
    })),
  };
  return sets.some(same) ? sets.map((s) => (same(s) ? added : s)) : [...sets, added];
}

/** Example of how an order line prints for a kind, shown while setting up the group. */
export function printedExample(prefix: string, draft: Pick<GroupDraft, 'name' | 'kind' | 'options'>): string {
  const names = draft.options.map((o) => o.name.trim()).filter(Boolean).slice(0, draft.kind === 'accompaniment' ? 2 : 1);
  if (names.length === 0) return '';
  const words = prefix || (draft.kind === 'choice' ? draft.name.trim() : '');
  return words ? `${words}: ${names.join(', ')}` : names.join(', ');
}
