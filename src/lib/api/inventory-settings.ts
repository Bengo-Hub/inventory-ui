import { apiClient } from './client';

// Tenant's saved default template/format for barcode label printing — PrintLabelsDialog (bulk)
// and BarcodeDialog (single-item) fall back to this when the operator hasn't chosen one for the
// current print, so a tenant's preferred label stock doesn't have to be re-picked every time.
export interface LabelPrintDefaults {
  format?: 'avery_a4' | 'thermal_zpl' | 'thermal_tspl' | 'dymo' | '';
  template?: string;
  rotate?: boolean | null;
}

export interface InventorySettings {
  tenant_id: string;
  low_stock_threshold_pct: number;
  critical_stock_threshold_pct: number;
  default_reorder_level: number;
  unit_reorder_defaults: Record<string, number>;
  expiry_warning_days: number;
  enable_low_stock_notifications: boolean;
  enable_expiry_notifications: boolean;
  notification_email?: string | null;
  default_warehouse_id?: string | null;
  enable_lot_tracking: boolean;
  enable_expiry_tracking: boolean;
  purchase_order_approval_required: boolean;
  auto_adjust_on_transfer: boolean;
  // Non-depletion (manual stock counting) policy: when true, RECIPE items sell without
  // depleting ingredient stock unless individually set to "tracked"; goods keep depleting.
  recipe_items_non_depleting_default: boolean;
  // When non-depleting, still record theoretical usage rows for AvT/food-cost reports.
  record_theoretical_usage: boolean;
  // Availability policy. false (the default) = availability is manual-only: running out of stock
  // only raises alerts and items keep selling into negative stock. true = items (and recipes whose
  // ingredient ran out) are automatically marked unavailable on POS and the ordering app.
  auto_hide_on_stock_out: boolean;
  // Break bulk: when a sale needs more loose units than are on hand, open just enough packs
  // (items linked through metadata.break_bulk). Default true; the link itself is the opt-in.
  auto_break_bulk?: boolean;
  lots_module_enabled: boolean;
  recipes_module_enabled: boolean;
  purchase_orders_enabled: boolean;
  supplier_management_enabled: boolean;
  // Add-on: requires a platform-admin TenantFeatureGrant ("multi_branch_pricing") before it can
  // be switched on here. When on, the Item Pricing tab exposes a per-outlet price override.
  per_outlet_pricing_enabled: boolean;
  // Add-on: requires a platform-admin TenantFeatureGrant ("batch_period_pricing"). When on, the
  // Aging Stock page and "Start Clearance" action become available.
  batch_period_pricing_enabled: boolean;
  stock_aging_threshold_days: number;
  // Hospitality modules
  enable_room_pricing: boolean;
  enable_facility_booking: boolean;
  enable_conference_packages: boolean;
  // Costing & tax / compliance
  costing_method: 'wavg' | 'fifo' | 'lifo' | 'fefo';
  default_target_margin_percent?: number | null;
  prices_inclusive_of_tax: boolean;
  /** '' = automatic (see automatic_tax_code). */
  default_tax_code: string;
  /** What automatic resolves to now: band B (VAT 16%) while VAT-active, band D (Non-VAT) otherwise. */
  automatic_tax_code?: string;
  vat_active?: boolean;
  /** Set on the save that changed default_tax_code: the background job applying it to every item. */
  tax_code_job?: { job_id?: string; code: string; items: number };
  label_print_defaults?: LabelPrintDefaults;
  /** Open tenant settings bag (price_guard, tot_ml, receipt_settlement, ...). */
  settings?: InventorySettingsBag;
  updated_at: string;
}

/** Pay suppliers on receipt. Off by default. */
export interface ReceiptSettlementSetting {
  auto_settle_on_receipt?: boolean;
  /** Treasury account preselected in the goods receipt dialog. */
  default_account_id?: string;
  default_method?: string;
}

/** Interchangeable items (C37): items sold in place of each other. Off by default. */
export interface InterchangeableItemsSetting {
  enabled?: boolean;
}

export interface InventorySettingsBag {
  receipt_settlement?: ReceiptSettlementSetting;
  interchangeable_items?: InterchangeableItemsSetting;
  [key: string]: unknown;
}

export interface UpdateInventorySettingsInput {
  low_stock_threshold_pct?: number;
  critical_stock_threshold_pct?: number;
  default_reorder_level?: number;
  unit_reorder_defaults?: Record<string, number>;
  expiry_warning_days?: number;
  enable_low_stock_notifications?: boolean;
  enable_expiry_notifications?: boolean;
  notification_email?: string | null;
  default_warehouse_id?: string | null;
  enable_lot_tracking?: boolean;
  enable_expiry_tracking?: boolean;
  purchase_order_approval_required?: boolean;
  auto_adjust_on_transfer?: boolean;
  recipe_items_non_depleting_default?: boolean;
  record_theoretical_usage?: boolean;
  auto_hide_on_stock_out?: boolean;
  default_target_margin_percent?: number;
  enable_room_pricing?: boolean;
  enable_facility_booking?: boolean;
  enable_conference_packages?: boolean;
  per_outlet_pricing_enabled?: boolean;
  batch_period_pricing_enabled?: boolean;
  stock_aging_threshold_days?: number;
  prices_inclusive_of_tax?: boolean;
  default_tax_code?: string;
  label_print_defaults?: LabelPrintDefaults;
  /** Merged into the stored settings bag key by key; a key set to null is removed. */
  settings?: { [key: string]: unknown };
}

export interface UpdateInventoryModulesInput {
  lots_module_enabled?: boolean;
  recipes_module_enabled?: boolean;
  purchase_orders_enabled?: boolean;
  supplier_management_enabled?: boolean;
}

function settingsBase(orgSlug: string) {
  return `/api/v1/${orgSlug}/inventory/settings`;
}

export const inventorySettingsApi = {
  get: (orgSlug: string) =>
    apiClient.get<InventorySettings>(settingsBase(orgSlug)),

  put: (orgSlug: string, body: UpdateInventorySettingsInput) =>
    apiClient.put<InventorySettings>(settingsBase(orgSlug), body),

  patchModules: (orgSlug: string, body: UpdateInventoryModulesInput) =>
    apiClient.patch<InventorySettings>(`${settingsBase(orgSlug)}/modules`, body),
};
