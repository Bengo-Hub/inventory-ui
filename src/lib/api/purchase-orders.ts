import { apiClient } from './client';

export type POStatus = 'draft' | 'sent' | 'partially_received' | 'received' | 'cancelled';

export interface POLineItem {
  id: string;
  item_id: string;
  item_name?: string;
  item_sku?: string;
  quantity: number;
  received_qty: number;
  /** Part of the line closed as never coming (on a receipt or by Close Short). */
  closed_qty?: number;
  unit_cost: number;
  total_cost: number;
  unit_id?: string;
  unit?: string; // unit abbreviation, e.g. "kg"
  /** The item's stock unit and how many of it one ordered unit holds (1 kg = 1000 g). */
  stock_unit?: string;
  stock_units_per_unit?: number;
  /** Selling-price adjustment decided at order time — carried through to (and still editable
   * on) the goods receipt, applied only once this line is actually received. */
  new_selling_price?: number;
  price_scope?: 'all_stock' | 'new_stock_only';
  /** The item's selling price as of now — context only, shown as "currently X" next to the
   * input; never itself written anywhere. */
  current_selling_price?: number;
  /** Input VAT: treasury tax code, the rate when ordered, and whether unit_cost holds the VAT. */
  tax_code?: string;
  tax_rate?: number;
  price_includes_tax?: boolean;
}

export interface PurchaseOrder {
  id: string;
  po_number: string;
  supplier_id: string;
  supplier_name?: string;
  warehouse_id: string;
  warehouse_name?: string;
  status: POStatus;
  /** Business date the order was raised, overriding created_at for display/reporting when set. */
  order_date?: string;
  expected_date?: string;
  received_date?: string;
  notes?: string;
  pay_term_days?: number | null;
  additional_shipping_charges?: number;
  line_items: POLineItem[];
  total_amount: number;
  created_by?: string;
  /** Resolved display name for created_by — who raised this purchase order. */
  created_by_name?: string;
  created_at: string;
  updated_at: string;
  /**
   * The order's unposted goods receipt, if any (detail view only). While it is set the order is
   * being received: Amend and Cancel are hidden, and Mark Received works on this receipt instead
   * of opening another one.
   */
  open_receipt?: OpenReceipt;
}

export interface OpenReceipt {
  id: string;
  grn_number: string;
  /** 'pending' while it waits for sign-off, 'approved' when signed off but not yet posted. */
  approval_status?: 'pending' | 'approved';
  /** More than one only for receipts created before the one-open-receipt rule. */
  count: number;
}

export interface ReceivePOResult {
  status: 'received';
  goods_receipt_id?: string;
  grn_number?: string;
}

export interface AmendPOResult {
  id: string;
  po_number: string;
  total_amount: number;
  status: POStatus;
  /** True when a sent order's total or supplier changed, so it must be approved/sent again. */
  returned_to_draft?: boolean;
}

export interface CreatePOInput {
  supplier_id: string;
  warehouse_id: string;
  expected_date?: string;
  /** Backdate the order under a business date other than today — "YYYY-MM-DD". */
  order_date?: string;
  notes?: string;
  pay_term_days?: number;
  additional_shipping_charges?: number;
  line_items: {
    item_id: string;
    quantity: number;
    unit_cost: number;
    unit_id?: string;
    new_selling_price?: number;
    price_scope?: 'all_stock' | 'new_stock_only';
  }[];
  /** Accepts the price guard's warnings (409 PRICE_GUARD_CONFIRM); a reason is required with it. */
  confirm_price_deviation?: boolean;
  price_deviation_reason?: string;
}

export interface POListParams {
  status?: POStatus;
  search?: string;
  supplier_id?: string;
  warehouse_id?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedPOs { data: PurchaseOrder[]; total: number; page: number; limit: number; hasMore: boolean; }

/** One treasury budget line a purchase draws on, with what is left after this PO. */
export interface POBudgetLine {
  budget_id: string;
  budget_name: string;
  line_name: string;
  planned: number;
  actual: number;
  committed: number;
  available: number;
  requested: number;
  action: 'ok' | 'warn' | 'stop';
}

/** Treasury's verdict on a PO: warn still sends, stop blocks unless an approver overrides. */
export interface POBudgetCheck {
  action: 'ok' | 'warn' | 'stop';
  lines: POBudgetLine[];
}

export interface SendPOResult {
  status: string;
  budget?: POBudgetCheck;
}

export const purchaseOrdersApi = {
  list: (orgSlug: string, params?: POListParams, signal?: AbortSignal): Promise<PaginatedPOs> =>
    apiClient.get<PaginatedPOs>(`/api/v1/${orgSlug}/inventory/purchase-orders`, params, { signal }),

  get: (orgSlug: string, id: string) =>
    apiClient.get<PurchaseOrder>(`/api/v1/${orgSlug}/inventory/purchase-orders/${id}`),

  create: (orgSlug: string, data: CreatePOInput) =>
    apiClient.post<PurchaseOrder>(`/api/v1/${orgSlug}/inventory/purchase-orders`, data),

  receive: (orgSlug: string, id: string, receivedItems?: { item_id: string; received_qty: number }[]) =>
    apiClient.put<ReceivePOResult>(`/api/v1/${orgSlug}/inventory/purchase-orders/${id}/receive`, { items: receivedItems }),

  amend: (orgSlug: string, id: string, data: CreatePOInput) =>
    apiClient.put<AmendPOResult>(`/api/v1/${orgSlug}/inventory/purchase-orders/${id}/amend`, data),

  /**
   * Sends the PO to the supplier. Treasury checks it against the tenant's budgets first: a stop
   * answers 409 OVER_BUDGET, and approvals or procurement managers may resend with overrideBudget.
   */
  send: (orgSlug: string, id: string, overrideBudget = false) =>
    apiClient.put<SendPOResult>(
      `/api/v1/${orgSlug}/inventory/purchase-orders/${id}/send${overrideBudget ? '?override_budget=true' : ''}`,
      {},
    ),

  cancel: (orgSlug: string, id: string) =>
    apiClient.put<PurchaseOrder>(`/api/v1/${orgSlug}/inventory/purchase-orders/${id}/cancel`, {}),
  /** The supplier sent part of the order and will not send the rest: settle it as received for what
   *  came. Stock already holds what was received; the shortfall goes in the notes and audit log. */
  closeShort: (orgSlug: string, id: string, reason?: string) =>
    apiClient.post<{ status: string; closed_short: boolean; not_delivered: { name: string; ordered: number; received: number; missing: number }[] }>(
      `/api/v1/${orgSlug}/inventory/purchase-orders/${id}/close-short`, { reason: reason?.trim() || undefined }),
  /** Permanent delete. Platform owners only (the API checks the signed claim and answers 403 otherwise). */
  hardDelete: (orgSlug: string, id: string) =>
    apiClient.delete<{ deleted: boolean; id: string; receipts_deleted: number; approvals_deleted: number }>(
      `/api/v1/${orgSlug}/inventory/purchase-orders/${id}?hard=true`,
    ),
};
