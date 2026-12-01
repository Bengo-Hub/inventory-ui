/**
 * What a goods receipt does to an item's cost, mirroring inventory-api's RecomputeStandardCost:
 * - wavg: the running average blends on-hand stock at the current cost with the received units,
 *   and every unit sold afterwards is costed at that average;
 * - fifo/lifo/fefo: stock on hand keeps its own cost and the received units cost what was paid.
 * When stock on hand is zero or negative there is nothing to blend, so the receipt cost wins.
 */
export interface ReceiptCostInput {
  method: 'wavg' | 'fifo' | 'lifo' | 'fefo' | string;
  onHand?: number;
  currentCost?: number;
  /** Received quantity and its unit cost, both in the PO (order) unit. */
  receivedQty: number;
  receiptCost: number;
  /**
   * How many stock units one order unit holds (1 kg ordered, stocked in g: 1000). onHand,
   * currentCost and sellingPrice are per stock unit, so the receipt is converted before blending.
   * Missing or invalid means the two units are the same.
   */
  stockUnitsPerUnit?: number;
  sellingPrice?: number;
}

export interface ReceiptCostPreview {
  method: string;
  currentCost: number;
  /** The receipt's cost per stock unit. */
  receiptCost: number;
  /** The cost used for units sold after this receipt (average for wavg, receipt cost otherwise). */
  resultingCost: number;
  sellingPrice?: number;
  /** Gross margin % of sellingPrice over resultingCost, when a price is known. */
  marginPct?: number;
}

export function receiptCostPreview(i: ReceiptCostInput): ReceiptCostPreview | null {
  if (!Number.isFinite(i.receiptCost) || i.receiptCost < 0) return null;
  if (i.currentCost === undefined || !Number.isFinite(i.currentCost)) return null;
  const f = i.stockUnitsPerUnit && Number.isFinite(i.stockUnitsPerUnit) && i.stockUnitsPerUnit > 0 ? i.stockUnitsPerUnit : 1;
  const qty = i.receivedQty * f;
  const receiptCost = Math.round((i.receiptCost / f) * 10000) / 10000;
  if (qty <= 0 || i.currentCost === receiptCost) return null;
  const onHand = Math.max(0, i.onHand ?? 0);
  let resultingCost = receiptCost;
  if (i.method === 'wavg' && onHand > 0) {
    resultingCost = (onHand * i.currentCost + qty * receiptCost) / (onHand + qty);
  }
  resultingCost = Math.round(resultingCost * 10000) / 10000;
  const price = i.sellingPrice;
  const marginPct = price && price > 0 ? ((price - resultingCost) / price) * 100 : undefined;
  return {
    method: i.method,
    currentCost: i.currentCost,
    receiptCost,
    resultingCost,
    sellingPrice: price,
    marginPct,
  };
}
