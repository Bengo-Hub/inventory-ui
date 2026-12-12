// Hand-off from another page (Reorder Suggestions) to the Purchase Orders page: the items and
// quantities to start a new order with. Kept in sessionStorage for one read, so it stays in this
// tab and never outlives the navigation.

const KEY = 'inventory:po-prefill';

export interface POPrefillLine {
  itemId: string;
  sku: string;
  quantity: number;
}

export interface POPrefill {
  warehouseId?: string;
  supplierId?: string;
  lines: POPrefillLine[];
}

/** Most lines one hand-off carries (each is looked up when the order opens). */
export const MAX_PREFILL_LINES = 50;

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
