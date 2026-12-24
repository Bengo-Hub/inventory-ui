/**
 * The pack a loose item is sold out of (item metadata.break_bulk). When a sale needs more loose
 * units than are on hand, inventory-api opens just enough packs at that location, carrying the
 * cost, if the tenant's "Open packs automatically at sale" switch is on.
 */
export interface BreakBulkLink {
  parent_item_id: string;
  parent_sku: string;
  /** Shown in the form only; the server stores id, sku and units. */
  parent_name?: string;
  units_per_parent: number;
}

/** Reads a valid link from item metadata, or null. */
export function breakBulkFromMetadata(metadata?: Record<string, unknown> | null): BreakBulkLink | null {
  const raw = metadata?.break_bulk;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const units = Number(r.units_per_parent);
  if (typeof r.parent_item_id !== 'string' || !r.parent_item_id || !(units > 1)) return null;
  return {
    parent_item_id: r.parent_item_id,
    parent_sku: typeof r.parent_sku === 'string' ? r.parent_sku : '',
    parent_name: typeof r.parent_name === 'string' ? r.parent_name : undefined,
    units_per_parent: units,
  };
}

/** The metadata value to save for a link (never the display name), or undefined for none. */
export function breakBulkToMetadata(link: BreakBulkLink | null): Record<string, unknown> | undefined {
  if (!link || !link.parent_item_id || !(link.units_per_parent > 1)) return undefined;
  return { parent_item_id: link.parent_item_id, parent_sku: link.parent_sku, units_per_parent: link.units_per_parent };
}

/**
 * The metadata an item form saves. inventory-api replaces metadata as a whole, so the item's
 * existing keys (variant links, tax code source and anything the form does not edit) are kept
 * and only the keys the form owns are replaced.
 */
export function mergeFormMetadata(
  existing: Record<string, unknown> | null | undefined,
  owned: readonly string[],
  values: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(existing ?? {}) };
  for (const k of owned) delete out[k];
  for (const [k, v] of Object.entries(values)) if (v !== undefined) out[k] = v;
  return out;
}
