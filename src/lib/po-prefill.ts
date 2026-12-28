// Hand-off from another page (Reorder Suggestions) to the Purchase Orders page: the items and
// quantities to start a new order with. Kept in sessionStorage for one read, so it stays in this
// tab and never outlives the navigation.

const KEY = 'inventory:po-prefill';

export interface POPrefillLine {
  itemId: string;
  sku: string;
  /** In the item's stock unit; the order turns it into the unit the item is bought in. */
  quantity: number;
}

export interface POPrefill {
  warehouseId?: string;
  supplierId?: string;
  lines: POPrefillLine[];
}

/** Most lines one hand-off carries (each is looked up when the order opens). */
export const MAX_PREFILL_LINES = 50;

/** The suggestions of one preferred supplier; `supplierId` is '' for items without one. */
export interface SupplierGroup<T> {
  supplierId: string;
  name: string;
  rows: T[];
}

/** Splits suggestions by preferred supplier, because an order goes to one supplier: the supplier
 *  with the most items first, items without a supplier last. */
export function groupBySupplier<T extends { preferred_supplier_id?: string; preferred_supplier_name?: string }>(rows: T[]): SupplierGroup<T>[] {
  const groups = new Map<string, SupplierGroup<T>>();
  for (const row of rows) {
    const id = row.preferred_supplier_id ?? '';
    const group = groups.get(id) ?? { supplierId: id, name: id ? row.preferred_supplier_name || 'Unnamed supplier' : 'No preferred supplier', rows: [] };
    group.rows.push(row);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => Number(!a.supplierId) - Number(!b.supplierId) || b.rows.length - a.rows.length);
}

export function savePOPrefill(p: POPrefill): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...p, lines: p.lines.slice(0, MAX_PREFILL_LINES) }));
  } catch {
    // storage full or blocked: the order simply opens empty
  }
}

/** Returns the hand-off once and clears it. */
export function takePOPrefill(): POPrefill | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const p = JSON.parse(raw) as POPrefill;
    if (!Array.isArray(p?.lines)) return null;
    const lines = p.lines.filter((l) => l && typeof l.itemId === 'string' && typeof l.sku === 'string' && l.quantity > 0);
    return lines.length > 0 ? { ...p, lines: lines.slice(0, MAX_PREFILL_LINES) } : null;
  } catch {
    return null;
  }
}
