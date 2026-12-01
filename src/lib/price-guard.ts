/**
 * Purchase price guard (inventory-api, 2026-12-01). PO create/amend and goods receipt create answer:
 * - 422 PRICE_GUARD_REFUSED: a line is invalid or a price is far enough from the current cost to be
 *   a unit error (default 20x); the user must fix the line.
 * - 409 PRICE_GUARD_CONFIRM: a price is unusual (default 3x off, or a line total typed as the unit
 *   price); the user may resend with confirm_price_deviation=true and a reason.
 */
export interface PriceGuardIssue {
  line: number;
  item_id: string;
  sku?: string;
  name?: string;
  reason: string;
  message: string;
  current_cost_per_stock_unit?: number;
  entered_cost_per_stock_unit?: number;
  stock_unit?: string;
  order_unit?: string;
  stock_units_per_order_unit?: number;
}

export interface PriceGuardResponse {
  code: 'PRICE_GUARD_REFUSED' | 'PRICE_GUARD_CONFIRM';
  message: string;
  issues: PriceGuardIssue[];
}

/** Returns the guard payload when the error is a price guard answer, else null. */
export function priceGuardFromError(err: unknown): PriceGuardResponse | null {
  const data = (err as { response?: { data?: unknown } })?.response?.data;
  if (!data || typeof data !== 'object') return null;
  const d = data as Partial<PriceGuardResponse>;
  if ((d.code === 'PRICE_GUARD_REFUSED' || d.code === 'PRICE_GUARD_CONFIRM') && Array.isArray(d.issues)) {
    return { code: d.code, message: d.message ?? '', issues: d.issues };
  }
  return null;
}
