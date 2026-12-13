// Pay suppliers on receipt ("Settle now"): the pure helpers behind the goods receipt dialog's
// settlement section. No imports, so node-tests can load this file directly.

/** Offline methods a receipt can be settled with (treasury records them, it does not dispatch). */
export const SETTLEMENT_METHODS: { value: string; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'mpesa_manual', label: 'M-PESA (sent by hand)' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'bank', label: 'Bank deposit' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'card', label: 'Card' },
  { value: 'mtn_momo_manual', label: 'MTN MoMo (sent by hand)' },
  { value: 'airtel_money_manual', label: 'Airtel Money (sent by hand)' },
  { value: 'other_manual', label: 'Other' },
];

/**
 * Whether pay-on-receipt is on in the tenant's saved setting. It is on unless the tenant turned it
 * off (same default as inventory-api's ReceiptSettlementFor); the plan feature is checked apart.
 */
export function autoSettleOn(setting?: { auto_settle_on_receipt?: boolean } | null): boolean {
  return setting?.auto_settle_on_receipt !== false;
}

const NEEDS_REFERENCE =new Set(['mpesa_manual', 'bank_transfer', 'bank', 'cheque']);

/** Whether the method's reference (the M-PESA code, the bank or cheque reference) is required. */
export function settlementNeedsReference(method: string): boolean {
  return NEEDS_REFERENCE.has(method);
}

/** Rounds money to the cent. */
export function roundCents(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

/**
 * What a received line adds to the supplier bill: accepted quantity at the order price, plus its
 * input VAT when the price is without VAT. Treasury bills the order line price, not the receipt's
 * own unit cost, so this matches the bill.
 */
export function receiptLineGross(acceptedQty: number, orderUnitPrice: number, taxRate?: number, priceIncludesTax?: boolean): number {
  const net = roundCents(Math.max(0, acceptedQty) * Math.max(0, orderUnitPrice));
  if (!taxRate || priceIncludesTax) return net;
  return roundCents(net + roundCents((net * taxRate) / 100));
}

/**
 * Spreads amount over weights in whole cents, largest remainder first, so the parts always add up
 * to the amount exactly. Lines with no weight get nothing. Same rule as inventory-api's
 * prorateCents, so the split shown is the split sent.
 */
export function prorateCents(amount: number, weights: number[]): number[] {
  const out = weights.map(() => 0);
  const cents = Math.round(amount * 100);
  const totalW = weights.reduce((s, w) => (w > 0 ? s + w : s), 0);
  if (!(cents > 0) || !(totalW > 0)) return out;
  const parts = weights.map(() => 0);
  const rems: { i: number; frac: number }[] = [];
  let allocated = 0;
  weights.forEach((w, i) => {
    if (!(w > 0)) return;
    const exact = (cents * w) / totalW;
    const whole = Math.floor(exact);
    parts[i] = whole;
    allocated += whole;
    rems.push({ i, frac: exact - whole });
  });
  // Array.prototype.sort is stable, so equal remainders keep line order.
  rems.sort((a, b) => b.frac - a.frac);
  for (let k = 0; allocated < cents && rems.length > 0; k = (k + 1) % rems.length) {
    parts[rems[k].i] += 1;
    allocated += 1;
  }
  return parts.map((p) => p / 100);
}

export interface SettlementPreviewLine {
  key: string;
  gross: number;
}

export interface SettlementPreview {
  /** What will be recorded as paid now. */
  paid: number;
  /** The receipt's bill total. */
  total: number;
  /** Left open on the bill. */
  remaining: number;
  /** Paid per line, in line order. */
  perLine: number[];
}

/**
 * What a settlement pays: the ticked lines in full, or the amount (capped at the receipt total)
 * spread over the lines by their cost.
 */
export function settlementPreview(lines: SettlementPreviewLine[], mode: 'lines' | 'amount', paidKeys: Set<string>, amount: number): SettlementPreview {
  const total = roundCents(lines.reduce((s, l) => s + l.gross, 0));
  let perLine: number[];
  if (mode === 'amount') {
    const capped = roundCents(Math.min(Math.max(0, amount), total));
    perLine = prorateCents(capped, lines.map((l) => l.gross));
  } else {
    perLine = lines.map((l) => (paidKeys.has(l.key) ? l.gross : 0));
  }
  const paid = roundCents(perLine.reduce((s, v) => s + Math.round(v * 100), 0) / 100);
  return { paid, total, remaining: roundCents(total - paid), perLine };
}
