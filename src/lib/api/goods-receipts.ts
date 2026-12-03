import { apiClient } from './client';

export type GRNStatus = 'draft' | 'posted' | 'cancelled';

export interface GRNLine {
  id?: string;
  purchase_order_line_id?: string | null;
  item_id: string;
  /** Human identifiers (enriched by the API) — render these in tables, never the raw item UUID. */
  item_name?: string;
  sku?: string;
  barcode?: string;
  quantity_received: number;
  quantity_accepted: number;
  quantity_rejected: number;
  unit_cost: number;
  rejection_reason?: string;
  serials?: string[];
  lot_number?: string;
  close_remaining?: boolean;
}

export interface GoodsReceipt {
  id: string;
  grn_number: string;
  purchase_order_id: string;
  supplier_id?: string | null;
  warehouse_id?: string | null;
  /** Receiving outlet/warehouse's human name — enriched by the API. */
  warehouse_name?: string;
  status: GRNStatus;
  notes?: string;
  received_date: string;
  received_by?: string;
  /** Resolved display name for received_by — who received this stock. */
  received_by_name?: string;
  lines?: GRNLine[];
  /** The supplier payment recorded on receipt (Settle now), if any. */
  settlement?: GRNSettlementInput;
}

/**
 * "Settle now": the supplier was paid when the goods arrived. amount set = the amount paid, spread
 * over the received lines by their cost; otherwise paid_lines lists the lines paid in full (PO line
 * ids). Treasury records it against the receipt's bill through its normal bill payment.
 */
export interface GRNSettlementInput {
  /** Treasury account the money left from (cash, bank or mobile money). */
  account_id: string;
  /** cash | mpesa_manual | bank_transfer | bank | cheque | ... */
  method: string;
  /** M-PESA code or bank reference; required for mpesa_manual and bank payments, never reused. */
  reference?: string;
  amount?: number;
  paid_lines?: string[];
}

/** A treasury account a supplier can be paid from on receipt. */
export interface SettlementAccount {
  id: string;
  account_type: 'cash' | 'bank' | 'mobile_money';
  account_name: string;
  bank_name?: string;
  account_number?: string;
  currency: string;
  default_payment_methods?: string[];
}

export interface SettlementAccountsResponse {
  data: SettlementAccount[];
  auto_settle_on_receipt: boolean;
  default_account_id?: string;
  default_method?: string;
}

/** The supplier bill treasury raised for a receipt. settle_error: why a payment did not go through. */
export interface GoodsReceiptBill {
  bill_id: string;
  bill_number: string;
  status: string;
  total_amount: string | number;
  amount_paid: string | number;
  settle_error?: string;
}

export interface CreateGRNLineInput {
  purchase_order_line_id?: string;
  item_id: string;
  quantity_received: number;
  quantity_accepted?: number;
  quantity_rejected?: number;
  unit_cost?: number;
  rejection_reason?: string;
  /** Serial numbers for serial-tracked items: one per accepted unit. */
  serials?: string[];
  /** Lot/batch number for lot-tracked or perishable items. */
  lot_number?: string;
  /** Lot expiry date (RFC3339) for perishable items. */
  expiry_date?: string;
  /** New selling price captured alongside this receipt's cost, if adjusted here. */
  new_selling_price?: number;
  /**
   * 'all_stock' (default): applies new_selling_price immediately, everywhere.
   * 'new_stock_only': queues it — old stock keeps selling at its current price until every
   * cost layer that existed before this receipt has sold through.
   */
  price_scope?: 'all_stock' | 'new_stock_only';
  /** The rest of this order line will not be delivered: closed on the PO line when the receipt posts. */
  close_remaining?: boolean;
}

export interface CreateGRNInput {
  warehouse_id?: string;
  received_by?: string;
  /** Day the goods arrived (YYYY-MM-DD); omit for today. An earlier day back-dates the receipt. */
  received_date?: string;
  notes?: string;
  lines: CreateGRNLineInput[];
  /** Accepts the price guard's warnings (409 PRICE_GUARD_CONFIRM); a reason is required with it. */
  confirm_price_deviation?: boolean;
  price_deviation_reason?: string;
  /** Paid on receipt; only accepted while the tenant's auto-settle setting is on. */
  settlement?: GRNSettlementInput;
}

export interface GRNListParams { status?: GRNStatus; purchase_order_id?: string; from?: string; to?: string; page?: number; limit?: number; }
export interface PaginatedGRNs { data: GoodsReceipt[]; total: number; page: number; limit: number; hasMore: boolean; }

export interface MatchLine { item_id: string; ordered: number; received: number; status: string; }
export interface MatchResult {
  purchase_order_id: string;
  po_number: string;
  ordered_total: number;
  received_total: number;
  po_amount: number;
  invoiced_qty: number;
  invoice_total: number;
  status: string;
  lines: MatchLine[];
}

const base = (org: string) => `/api/v1/${org}/inventory/goods-receipts`;
const poBase = (org: string) => `/api/v1/${org}/inventory/purchase-orders`;

export const goodsReceiptsApi = {
  list: (org: string, params?: GRNListParams): Promise<PaginatedGRNs> => apiClient.get<PaginatedGRNs>(base(org), params),
  get: (org: string, id: string) => apiClient.get<GoodsReceipt>(`${base(org)}/${id}`),
  create: (org: string, poId: string, data: CreateGRNInput) => apiClient.post<GoodsReceipt>(`${poBase(org)}/${poId}/goods-receipts`, data),
  post: (org: string, id: string) => apiClient.post<GoodsReceipt>(`${base(org)}/${id}/post`, {}),
  /** Cancels a draft receipt (a duplicate, or one that will not be posted). Posted receipts cannot be cancelled. */
  cancel: (org: string, id: string) => apiClient.post<GoodsReceipt>(`${base(org)}/${id}/cancel`, {}),
  /** The supplier bill for this receipt (null until treasury has billed it). */
  bill: (org: string, id: string) => apiClient.get<{ bill: GoodsReceiptBill | null }>(`${base(org)}/${id}/bill`),
  /** Treasury accounts a supplier can be paid from on receipt, with the tenant's auto-settle setting. */
  settlementAccounts: (org: string) => apiClient.get<SettlementAccountsResponse>(`/api/v1/${org}/inventory/settlement-accounts`),
  match: (org: string, poId: string, invoicedQty?: number, invoiceTotal?: number): Promise<MatchResult> =>
    apiClient.get<MatchResult>(`${poBase(org)}/${poId}/match`, { invoiced_qty: invoicedQty, invoice_total: invoiceTotal }),
};
