import { apiClient } from './client';

export interface RecurrenceConfig {
  type: 'daily' | 'weekly' | 'monthly' | 'yearly';
  time?: string;        // "HH:MM" (24h)
  days?: number[];      // weekly: 0=Sun..6=Sat
  monthDay?: number;    // monthly by date: 1-31
  weekNum?: number;     // monthly by weekday: 1-4 or -1 (last)
  weekDay?: number;     // monthly by weekday: 0-6
  yearMonth?: number;   // yearly: 1-12
  yearDay?: number;     // yearly: 1-31
}

export interface Item {
  id: string;
  sku: string;
  name: string;
  description?: string;
  type: 'GOODS' | 'SERVICE' | 'RECIPE' | 'INGREDIENT' | 'VOUCHER' | 'EQUIPMENT';
  category_id?: string;
  category_name?: string;
  // Brand (ItemBrand master, tenant-scoped) + free-text manufacturer/model. GOODS-only on
  // the item form. brand_name/brand_code are read-only, surfaced by inventory-api when the
  // brand edge is loaded. model identifies the exact product variant (e.g. "HP 840 8/256")
  // that serial units + warranties are registered against.
  brand_id?: string | null;
  brand_name?: string;
  brand_code?: string;
  manufacturer?: string;
  model?: string;
  // Preferred supplier for procurement (drives per-vendor PO split). Bound on the item form.
  // preferred_supplier_name is read-only, surfaced by inventory-api when the edge is loaded.
  preferred_supplier_id?: string | null;
  preferred_supplier_name?: string;
  unit_id?: string;
  is_active: boolean;
  // End-of-Life: non-null = the item is marked EOL (hidden everywhere) and awaiting auto-purge.
  end_of_life_at?: string | null;
  // End of Life listing only: when the purge deletes the item, or why it keeps it (history).
  eol_purge_at?: string | null;
  eol_kept_reason?: string;
  image_url?: string;
  // Multi-image gallery (ItemAsset). image_url above stays the PRIMARY image for
  // backward compatibility; images[] is the full ordered set (primary first).
  images?: ItemImage[];
  barcode?: string;
  barcode_type?: string;
  requires_age_verification: boolean;
  is_controlled_substance?: boolean;
  is_perishable: boolean;
  track_lots: boolean;
  /** Never charged at POS even if a selling price exists (free accompaniments, supplies). */
  non_billable?: boolean;
  /** Excluded from ALL sales surfaces (POS, ordering) while staying stockable/purchasable — ingredients, internal supplies. */
  not_for_sale?: boolean;
  /** RECIPE items only: may be picked as an ingredient in other recipes (reusable menu component). */
  usable_in_recipes?: boolean;
  track_serial_numbers: boolean;
  shelf_life_days?: number | null;
  weight_kg?: number;
  dimensions_cm?: { length?: number; width?: number; height?: number } | null;
  duration_minutes?: number | null;
  reorder_level?: number;
  reorder_quantity?: number;
  cost_price?: number | null;
  suggested_price?: number | null;
  // Purchase pack fields — how the item is bought (e.g. 52.50 per 500 ml packet).
  // purchase_pack_size is in BASE units per pack; cost_price = purchase_price / pack_size / yield_pct.
  purchase_price?: number | null;
  purchase_pack_size?: number | null;
  purchase_unit?: string;
  yield_pct?: number | null;
  // Content-per-unit bridge: how much of unit_content_uom ONE stock unit contains
  // (750ml whiskey bottle stocked in pieces → 750 + 'ml'). Lets ml/g recipe lines
  // (tots, pours) cost + deduct fractional stock units.
  unit_content_qty?: number | null;
  unit_content_uom?: string | null;
  // Depletion behavior: 'default' (RECIPE items follow tenant policy) | 'tracked' | 'non_depleting'.
  stock_tracking_mode?: 'default' | 'tracked' | 'non_depleting';
  min_selling_price?: number | null;
  max_selling_price?: number | null;
  target_margin_percent?: number | null;
  // Tax / compliance (treasury-api is the rate source of truth)
  tax_code_id?: string;
  tax_inclusive?: boolean;
  // KRA eTIMS catalog classification (drives treasury's eTIMS item registration)
  etims_item_cls_cd?: string;
  etims_pkg_unit_cd?: string;
  etims_qty_unit_cd?: string;
  // Read only: the class the item registers with at KRA (its own, else its category's) and
  // where it came from ('item' or 'category'; empty when neither is set).
  etims_item_cls_effective?: string;
  etims_item_cls_source?: 'item' | 'category' | '';
  // Read-only effective price + tax split enriched by inventory-api for POS/ordering
  selling_price?: number | null;
  net_price?: number | null;
  tax_amount?: number | null;
  tax_rate?: number | null;
  tags?: string[];
  metadata?: Record<string, unknown>;
  // Current stock levels (sum across all warehouses, from ListItems).
  available?: number | null;
  on_hand?: number | null;
  // True when the item keeps a balance of its own. A menu recipe does not: its available and
  // on_hand are the portions its ingredients can still make. Set on item lists only.
  holds_stock?: boolean;
  // Display text for unit_id (e.g. "btl"/"BOTTLE") — on_hand/available are counted in this
  // unit, which is NOT necessarily the unit_content_uom below.
  unit_abbreviation?: string;
  unit_name?: string;
  // on_hand/available re-expressed in unit_content_uom (e.g. a 0.86 btl balance with
  // unit_content_qty=50/uom=ml -> 43 ml) — present only when the item has a content bridge.
  available_content_qty?: number | null;
  on_hand_content_qty?: number | null;
  // Event capacity fields — SERVICE type only
  total_capacity?: number | null;
  booked_capacity?: number | null;
  event_start_at?: string | null;
  event_end_at?: string | null;
  event_venue?: string | null;
  // Hospitality fields — room-type / facility / amenity SERVICE items
  use_case?: ItemUseCase;
  meal_plan?: MealPlan | null;
  occupancy_basis?: 'per_person_sharing' | 'per_room' | null;
  max_adults?: number | null;
  max_children?: number | null;
  extra_bed_allowed?: boolean;
  single_supplement?: number | null;
  // E-commerce / marketplace attributes — online storefront + marketplace feeds (Google
  // Shopping / Jumia etc.). Additive; surfaced by inventory-api on every item read.
  gtin?: string;                 // GTIN-8/12/13/14 barcode for marketplace feeds
  mpn?: string;                  // manufacturer part number
  condition?: string;            // NEW | REFURBISHED | USED | OPEN_BOX (or '' = unset)
  slug?: string;                 // storefront URL slug
  short_description?: string;    // product-card description
  meta_title?: string;           // SEO
  meta_description?: string;      // SEO
  country_of_origin?: string;    // customs / marketplace compliance
  hs_code?: string;              // customs tariff code
  is_returnable?: boolean;       // customer return allowed (backend default true)
  return_window_days?: number | null; // null = tenant default
  allow_backorder?: boolean;     // orderable when out of stock
  is_discontinued?: boolean;     // hidden from new listings, existing stock still sellable
  // What can be chosen on the item, in the order it is shown. Read only; written with the
  // modifier group calls (lib/api/modifiers).
  modifier_groups?: { id: string; name: string; kind: string; kind_label: string; options: { id: string; name: string }[] }[];
  // Variants: a parent lists its active children in variants[] when the list is read with
  // include=variants. A child carries variant_of (parent item id) and its attributes. All
  // three are read only; write them with itemsApi.saveVariants.
  has_variants?: boolean;
  variants?: ItemVariant[];
  variant_of?: string;
  variant_attributes?: Record<string, string>;
  created_at: string;
  updated_at: string;
}

/** One variant of a parent item. id is the child item's own id. */
export interface ItemVariant {
  id: string;
  sku: string;
  name: string;
  price: number;
  attributes?: Record<string, string>;
  barcode?: string;
  is_active: boolean;
  image_url?: string;
  /** Summed over every warehouse. */
  on_hand?: number | null;
  available?: number | null;
}

/** Axis name (lower case, e.g. "size") to its values in display order. */
export type VariantAxes = Record<string, string[]>;

export interface SaveVariantRow {
  attributes: Record<string, string>;
  /** Blank lets the server build PARENTSKU-RED-M. */
  sku?: string;
  barcode?: string;
  /** Omitted keeps the existing price, or copies the parent price for a new variant. */
  price?: number;
  is_active?: boolean;
}

/** The full matrix. Existing children left out of rows are deactivated, never deleted. */
export interface SaveVariantsInput {
  axes: VariantAxes;
  rows: SaveVariantRow[];
}

export type ItemUseCase =
  | 'RETAIL'
  | 'PHARMACY'
  | 'FOOD_BEVERAGE'
  | 'HOSPITALITY_ROOM'
  | 'HOSPITALITY_FACILITY'
  | 'CONFERENCE'
  | 'SALON_SERVICE'
  | 'AMENITY'
  | 'PROFESSIONAL_SERVICE'
  // Services trades: a services outlet's service profile shows only its own trade's services.
  | 'PRINTING_SERVICE'
  | 'AUTO_SERVICE'
  | 'LAUNDRY_SERVICE'
  | 'TAILORING_SERVICE'
  | 'REPAIR_SERVICE'
  | 'SPA_SERVICE'
  | 'NAIL_SERVICE';

export type MealPlan = 'RO' | 'BB' | 'HB' | 'FB' | 'AI';

export const ITEM_USE_CASES: { value: ItemUseCase; label: string }[] = [
  { value: 'RETAIL', label: 'Retail' },
  { value: 'FOOD_BEVERAGE', label: 'Food & Beverage' },
  { value: 'HOSPITALITY_ROOM', label: 'Hotel Room Type' },
  { value: 'HOSPITALITY_FACILITY', label: 'Facility' },
  { value: 'CONFERENCE', label: 'Conference Hall' },
  { value: 'PROFESSIONAL_SERVICE', label: 'Professional Service' },
  { value: 'PRINTING_SERVICE', label: 'Printing & Branding' },
  { value: 'SALON_SERVICE', label: 'Salon & Barber' },
  { value: 'NAIL_SERVICE', label: 'Nail Parlour' },
  { value: 'SPA_SERVICE', label: 'Spa & Wellness' },
  { value: 'AUTO_SERVICE', label: 'Garage & Car Wash' },
  { value: 'LAUNDRY_SERVICE', label: 'Laundry & Dry Cleaning' },
  { value: 'TAILORING_SERVICE', label: 'Tailoring & Fashion' },
  { value: 'REPAIR_SERVICE', label: 'Phone & Electronics Repair' },
  { value: 'AMENITY', label: 'Amenity' },
];

export const MEAL_PLANS: { value: MealPlan; label: string }[] = [
  { value: 'RO', label: 'Room Only' },
  { value: 'BB', label: 'Bed & Breakfast' },
  { value: 'HB', label: 'Half Board' },
  { value: 'FB', label: 'Full Board' },
  { value: 'AI', label: 'All Inclusive' },
];

export interface CreateItemInput {
  sku?: string;
  name: string;
  description?: string;
  type: string;
  category_id?: string;
  // Brand (ItemBrand uuid) + free-text manufacturer/model. GOODS-only on the item form.
  brand_id?: string | null;
  manufacturer?: string;
  model?: string;
  // Preferred supplier (uuid). Empty-string/null sentinel clears it on update.
  preferred_supplier_id?: string | null;
  unit_id?: string;
  // Update only: how many OLD stock units make one NEW unit when the stock unit changes across
  // dimensions (g to pc). The server rescales stock, costs and prices; same-dimension changes
  // (g to kg) need no factor.
  rescale_old_per_new?: number;
  barcode?: string;
  reorder_level?: number;
  reorder_quantity?: number;
  cost_price?: number;
  // Purchase pack fields (see Item). Send these when cost is entered as a pack price
  // so the API derives cost_price per base unit and records how the item is bought.
  purchase_price?: number;
  purchase_pack_size?: number;
  purchase_unit?: string;
  yield_pct?: number;
  // Content-per-unit + depletion mode (see Item). unit_content_qty 0 clears the bridge.
  unit_content_qty?: number;
  unit_content_uom?: string;
  stock_tracking_mode?: 'default' | 'tracked' | 'non_depleting';
  min_selling_price?: number;
  max_selling_price?: number;
  target_margin_percent?: number;
  tax_code_id?: string;
  tax_inclusive?: boolean;
  etims_item_cls_cd?: string;
  etims_pkg_unit_cd?: string;
  etims_qty_unit_cd?: string;
  is_active?: boolean;
  requires_age_verification?: boolean;
  is_controlled_substance?: boolean;
  is_perishable?: boolean;
  track_lots?: boolean;
  /** Never charged at POS even if a selling price exists (free accompaniments, supplies). */
  non_billable?: boolean;
  /** Excluded from ALL sales surfaces (POS, ordering); still stockable/purchasable. */
  not_for_sale?: boolean;
  /** RECIPE items only: may be picked as an ingredient in other recipes. */
  usable_in_recipes?: boolean;
  track_serial_numbers?: boolean;
  shelf_life_days?: number;
  barcode_type?: string;
  weight_kg?: number;
  dimensions_cm?: { length?: number; width?: number; height?: number };
  duration_minutes?: number;
  initial_quantity?: number;
  tags?: string[];
  image_url?: string;
  metadata?: Record<string, unknown>;
  // Event fields — SERVICE type only
  total_capacity?: number;
  event_start_at?: string;
  event_end_at?: string;
  event_venue?: string;
  // Hospitality fields
  use_case?: ItemUseCase;
  meal_plan?: MealPlan;
  occupancy_basis?: 'per_person_sharing' | 'per_room';
  max_adults?: number;
  max_children?: number;
  extra_bed_allowed?: boolean;
  single_supplement?: number;
  // E-commerce / marketplace attributes (see Item). All optional/additive.
  gtin?: string;
  mpn?: string;
  condition?: 'NEW' | 'REFURBISHED' | 'USED' | 'OPEN_BOX';
  slug?: string;
  short_description?: string;
  meta_title?: string;
  meta_description?: string;
  country_of_origin?: string;
  hs_code?: string;
  is_returnable?: boolean;
  /** Omit (undefined) to inherit the tenant default; a number sets an explicit window. */
  return_window_days?: number;
  allow_backorder?: boolean;
  is_discontinued?: boolean;
}

export type UpdateItemInput = Partial<CreateItemInput>;

// ── Multi-image (ItemAsset) ────────────────────────────────────────────────────

export interface ItemImage {
  id: string;
  url: string;
  file_name?: string;
  mime_type?: string;
  display_order: number;
  is_primary: boolean;
  created_at: string;
}

export interface UpdateItemImageInput {
  display_order?: number;
  is_primary?: boolean;
}

/** One item a bulk-uploaded file could belong to (POST /items/images/match). */
export interface ImageMatchCandidate {
  item_id: string;
  sku: string;
  name: string;
  is_active: boolean;
  has_image: boolean;
  image_url?: string;
  /** 0..1, the same trigram score Postgres ranked by; 1 for a SKU, barcode or exact name. */
  score: number;
}

/** sku and barcode are certain, exact is near certain, similar needs a person to confirm. */
export type ImageMatchKind = 'sku' | 'barcode' | 'exact' | 'similar' | 'none';

export interface ImageMatchResult {
  file_name: string;
  kind: ImageMatchKind;
  match?: ImageMatchCandidate;
  alternatives: ImageMatchCandidate[];
}

/** The server matches at most this many file names per request. */
export const IMAGE_MATCH_PAGE = 100;

function itemsBase(orgSlug: string) {
  return `/api/v1/${orgSlug}/inventory/items`;
}

export interface ItemSearchParams {
  type?: string;
  forRecipe?: boolean;
  warehouseId?: string;
}

/** Item search for SearchAddTable-based "search → click → add to a list" flows (bulk stock
 *  adjustment, bundle components, stock-take add-item boxes) — mirrors ItemSearchInput's own
 *  internal queryFn/params exactly, kept here as a plain async function since SearchAddTable's
 *  onSearch (fired from a debounced effect, not render) can't use a hook. ItemSearchInput itself
 *  is untouched — its many "persistent select" callers keep working exactly as before. */
export async function searchItems(
  orgSlug: string,
  query: string,
  params: ItemSearchParams = {},
  signal?: AbortSignal,
): Promise<Item[]> {
  if (!orgSlug || query.trim().length < 2) return [];
  const qp: Record<string, string> = { search: query };
  if (params.forRecipe) qp.for_recipe = '1';
  else if (params.type) qp.type = params.type;
  if (params.warehouseId) qp.warehouse_id = params.warehouseId;
  const res = await apiClient.get<{ data: Item[]; total: number } | Item[]>(itemsBase(orgSlug), qp, { signal });
  return Array.isArray(res) ? res : (res as { data: Item[] }).data ?? [];
}

export interface PaginatedItems {
  data: Item[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

// Column-correct CSV fallback for the bulk-import "Items" sheet. Mirrors the
// header row + one example row emitted by the inventory-api import-template
// endpoint (internal/http/handlers/inventory_import_template.go), so an imported
// CSV lines up with what the bulk-import parser expects.
function buildItemsTemplateCsv(): string {
  const headers = [
    'sku', 'name', 'type', 'description', 'category_name', 'unit_name',
    'cost_price', 'selling_price', 'is_perishable', 'track_lots',
    'reorder_level', 'reorder_quantity', 'barcode', 'tags', 'image_url',
    'requires_age_verification', 'is_active', 'initial_quantity', 'warehouse_name',
    'use_case', 'tax_code_id', 'tax_inclusive',
    'purchase_price', 'purchase_pack_size', 'purchase_unit', 'yield_pct',
    'weight_kg', 'dimensions_cm',
    'meal_plan', 'occupancy_basis', 'max_adults', 'max_children', 'extra_bed_allowed', 'single_supplement',
    'total_capacity', 'event_start_at', 'event_end_at', 'event_venue',
    'brand', 'manufacturer', 'model',
  ];
  const example: (string | number)[] = [
    'SOD001', 'Soda 300ml', 'GOODS', 'Resale beverage', 'Soft Drink', 'each',
    35, 150, 'FALSE', 'FALSE',
    10, 50, '', '', '',
    'FALSE', 'TRUE', 24, '',
    'FOOD_BEVERAGE', '', 'FALSE',
    35, 1, 'each', 1,
    0.33, '',
    '', '', '', '', '', '',
    '', '', '', '',
    'Coca-Cola', 'Coca-Cola Company', '330ml Can',
  ];
  const escape = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(','), example.map(escape).join(',')].join('\r\n') + '\r\n';
}

export interface ListItemsParams {
  type?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
  unit_id?: string;
  category_id?: string;
  /** ItemBrand master row — pairs with `model` below (Brand/Model filter comboboxes). */
  brand_id?: string;
  /** Exact-match free-text Model filter, same value space as ModelCombobox's suggestions. */
  model?: string;
  use_case?: string;
  /** 'only' = the "Not for selling" filter checkbox; 'exclude' = sales surfaces. */
  not_for_sale?: 'only' | 'exclude';
  /** Server-driven DataTable sort: whitelisted columns (sku, name, type, cost_price,
   *  min/max_selling_price, is_active, created_at, updated_at). */
  sort?: string;
  dir?: 'asc' | 'desc';
  /** 'variants' folds variant children into their parent's variants[] (hidden as rows). */
  include?: 'variants';
}

/** Per-id outcome reported by the bulk endpoints (idempotent skips, not errors). */
export interface BulkSkipped {
  id: string;
  reason: string;
}

export interface BulkActionResult {
  processed: number;
  skipped: BulkSkipped[];
}

export type BulkStatusAction =
  | 'activate'
  | 'deactivate'
  | 'not_for_sale_on'
  | 'not_for_sale_off'
  | 'non_depleting_on'
  | 'non_depleting_off';

/** Days an End-of-Life item waits before the purge deletes it (inventory-api EOL_RETENTION_DAYS).
 *  Used for wording only; each End of Life row carries its own eol_purge_at from the API. */
export const EOL_RETENTION_DAYS = 30;

/** An item's interchangeable link (C37): a two-way substitute group and one-way alternatives. */
export interface InterchangeableLink {
  group: string;
  alternatives: string[];
}

export interface ItemAlternative {
  item_id: string;
  sku: string;
  name: string;
  relation: 'group' | 'alternative';
  on_hand: number;
  available: number;
}

export interface ItemAlternatives {
  enabled: boolean;
  link?: InterchangeableLink;
  items: ItemAlternative[];
}

export const itemsApi = {
  list: async (orgSlug: string, params?: ListItemsParams, signal?: AbortSignal): Promise<PaginatedItems> => {
    const res = await apiClient.get<PaginatedItems | Item[]>(
      itemsBase(orgSlug),
      params as Record<string, string | number | undefined>,
      { signal },
    );
    if (Array.isArray(res)) {
      return { data: res, total: res.length, page: 1, limit: res.length, hasMore: false };
    }
    return res as PaginatedItems;
  },

  get: (orgSlug: string, sku: string) =>
    apiClient.get<Item>(`${itemsBase(orgSlug)}/${sku}`),

  // Fetch a single fully-enriched item by its UUID. The list endpoint supports an ?id=
  // filter that reuses the full enrichment (category name, effective/tax price, on-hand,
  // images), so the detail page renders the same shape as a catalog row — unlike
  // GET /items/{sku}, which resolves by SKU only and returns availability numbers.
  getById: async (orgSlug: string, id: string): Promise<Item | null> => {
    const res = await apiClient.get<PaginatedItems | Item[]>(itemsBase(orgSlug), {
      id,
      status: 'all',
      limit: 1,
    });
    const rows = Array.isArray(res) ? res : res.data ?? [];
    return rows[0] ?? null;
  },

  create: (orgSlug: string, data: CreateItemInput) =>
    apiClient.post<Item>(itemsBase(orgSlug), data),

  update: (orgSlug: string, sku: string, data: UpdateItemInput) =>
    apiClient.put<Item>(`${itemsBase(orgSlug)}/${sku}`, data),

  delete: (orgSlug: string, sku: string) =>
    apiClient.delete<void>(`${itemsBase(orgSlug)}/${sku}`),

  // Bulk multi-select actions (DataTable). Idempotent: re-posting the same ids is a
  // no-op reported via skipped[], never an error.
  bulkDelete: (orgSlug: string, ids: string[]) =>
    apiClient.post<BulkActionResult>(`${itemsBase(orgSlug)}/bulk-delete`, { ids }),

  bulkStatus: (orgSlug: string, ids: string[], action: BulkStatusAction) =>
    apiClient.post<BulkActionResult>(`${itemsBase(orgSlug)}/bulk-status`, { ids, action }),

  // End-of-Life: mark hides the item everywhere (POS, lists, ordering) and schedules it for
  // auto hard-delete after the retention window; restore un-marks it. The EOL listing itself is
  // itemsApi.list(orgSlug, { status: 'eol' }).
  markEOL: (orgSlug: string, sku: string) =>
    apiClient.post<Item>(`${itemsBase(orgSlug)}/${sku}/eol`, {}),

  restoreEOL: (orgSlug: string, sku: string) =>
    apiClient.post<Item>(`${itemsBase(orgSlug)}/${sku}/eol/restore`, {}),

  // Permanent hard-delete — platform-owner-only (gated server-side by RequirePlatformOwner()
  // on the /admin tree, not by orgSlug/tenant permission), bypassing the EOL retention window.
  // Refuses (409) when the item carries transactional history that must be preserved for the
  // audit trail — mark it End-of-Life instead and let the retention purge run.
  hardDeleteAdmin: (tenantId: string, sku: string) =>
    apiClient.delete<{ status: string }>(`/api/v1/admin/inventory/tenants/${tenantId}/items/${encodeURIComponent(sku)}`),

  // setPrice is the targeted selling-price correction endpoint (PATCH /items/{sku}/price →
  // SetSellingPriceBySKU) — the platform's single price-adjustment choke point: it updates
  // guardrails + RETAIL/WHOLESALE tier rows, cascades to the linked recipe's selling_price for
  // RECIPE items, and (2026-08) publishes inventory.item.updated so POS/treasury sync in real
  // time. Prefer this over update() for a pure price edit — it does strictly more than a
  // generic PUT and is the same tool a manager's "fix the catalog too" correction uses.
  setPrice: (orgSlug: string, sku: string, price: number) =>
    apiClient.patch<Item>(`${itemsBase(orgSlug)}/${sku}/price`, { price }),

  listEvents: (orgSlug: string, params?: { page?: number; limit?: number }): Promise<PaginatedItems> =>
    apiClient.get<PaginatedItems>(`/api/v1/${orgSlug}/inventory/events`, params as Record<string, string | number | undefined>),

  import: (orgSlug: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiClient.post<{ created: number; updated: number; failed: number; errors?: string[] }>(
      `${itemsBase(orgSlug)}/import`,
      form,
    );
  },

  bulkImport: (orgSlug: string, file: File, warehouseName?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (warehouseName) form.append('warehouse_name', warehouseName);
    return apiClient.post<BulkImportResult>(
      `/api/v1/${orgSlug}/inventory/bulk-import`,
      form,
    );
  },

  /** Queues the copy of a WooCommerce store's old images into storage. total 0: nothing waiting. */
  copyWooImages: (orgSlug: string) =>
    apiClient.post<{ job_id?: string; status: string; total?: number }>(`${itemsBase(orgSlug)}/import/woo-images`, {}),

  downloadTemplateUrl: (orgSlug: string) =>
    `/api/v1/${orgSlug}/inventory/import-template`,

  /**
   * Download the bulk-import template. The backend serves a multi-sheet XLSX
   * (Items / RecipeIngredients / ModifierGroups / ModifierOptions / InitialStock)
   * behind auth + tenant headers, so a plain <a href> would 404 against the UI
   * origin and carry no credentials. Fetch it as a Blob through the shared
   * apiClient (interceptors apply auth) and trigger a browser download.
   *
   * If the endpoint is unavailable we fall back to a client-generated CSV of the
   * Items sheet so the button always yields a usable, column-correct template.
   */
  downloadTemplate: async (orgSlug: string): Promise<void> => {
    let blob: Blob;
    let filename = 'inventory_import_template.xlsx';
    try {
      blob = await apiClient.getBlob(itemsApi.downloadTemplateUrl(orgSlug));
    } catch {
      blob = new Blob([buildItemsTemplateCsv()], { type: 'text/csv;charset=utf-8;' });
      filename = 'inventory-items-template.csv';
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  createMenuItemComposite: (orgSlug: string, payload: MenuItemCompositeRequest) =>
    apiClient.post<MenuItemCompositeResult>(`/api/v1/${orgSlug}/inventory/items/menu-item`, payload),

  // ── Variants (size, colour, ...) ───────────────────────────────────────────
  /** Active variants in axis order. */
  listVariants: (orgSlug: string, itemId: string): Promise<ItemVariant[]> =>
    apiClient.get<ItemVariant[]>(`${itemsBase(orgSlug)}/${itemId}/variants`).then((r) => r ?? []),

  /** Interchangeable items (C37): this item's link and the items that can replace it, with stock. */
  getAlternatives: (orgSlug: string, itemId: string, outletId?: string): Promise<ItemAlternatives> =>
    apiClient.get<ItemAlternatives>(`${itemsBase(orgSlug)}/${itemId}/alternatives`, outletId ? { outlet_id: outletId } : undefined),

  /** Sets the substitute group and one-way alternatives; empty values clear the link. */
  setInterchangeable: (orgSlug: string, itemId: string, link: InterchangeableLink) =>
    apiClient.put<{ item_id: string; link: InterchangeableLink }>(`${itemsBase(orgSlug)}/${itemId}/interchangeable`, link),

  /** Saves the whole matrix in one call; returns every child, active and inactive. */
  saveVariants: (orgSlug: string, itemId: string, input: SaveVariantsInput): Promise<ItemVariant[]> =>
    apiClient.put<ItemVariant[]>(`${itemsBase(orgSlug)}/${itemId}/variants`, input).then((r) => r ?? []),

  // ── Item images (multi-image gallery) ──────────────────────────────────────
  listImages: async (orgSlug: string, itemId: string): Promise<ItemImage[]> => {
    const res = await apiClient.get<{ images: ItemImage[] } | ItemImage[]>(`${itemsBase(orgSlug)}/${itemId}/images`);
    return Array.isArray(res) ? res : (res.images ?? []);
  },

  uploadImage: (orgSlug: string, itemId: string, file: File, setPrimary = false): Promise<ItemImage> => {
    const form = new FormData();
    form.append('file', file);
    if (setPrimary) form.append('set_primary', 'true');
    return apiClient.post<ItemImage>(`${itemsBase(orgSlug)}/${itemId}/images`, form);
  },

  updateImage: (orgSlug: string, itemId: string, imageId: string, input: UpdateItemImageInput): Promise<ItemImage> =>
    apiClient.patch<ItemImage>(`${itemsBase(orgSlug)}/${itemId}/images/${imageId}`, input),

  deleteImage: (orgSlug: string, itemId: string, imageId: string): Promise<void> =>
    apiClient.delete<void>(`${itemsBase(orgSlug)}/${itemId}/images/${imageId}`),

  /** Delete a picture uploaded for a new item and removed before the item was saved. The server
   *  only deletes the organisation's own unused item images. */
  discardUnsavedImage: (url: string): Promise<void> =>
    apiClient.post<void>('/api/v1/media/upload/discard', { url }),

  /** Suggest the item for each file name of a bulk image upload (at most IMAGE_MATCH_PAGE names). */
  matchImages: async (orgSlug: string, fileNames: string[]): Promise<ImageMatchResult[]> => {
    const res = await apiClient.post<{ matches: ImageMatchResult[] }>(`${itemsBase(orgSlug)}/images/match`, { file_names: fileNames });
    return res.matches ?? [];
  },

  // Branded PDF/CSV export of the catalog — same filters as the list (minus pagination/sort),
  // plus an outlet override. Streamed from inventory-api's docs report engine; feed the blob to
  // the shared PdfPreview (pdf) or trigger a direct download (csv), same pattern as reportsApi's
  // *Doc functions.
  exportDoc: (orgSlug: string, params?: ProductsExportParams): Promise<Blob> =>
    apiClient.getBlob(`${itemsBase(orgSlug)}/export`, params as Record<string, string | undefined>),
};

export interface ProductsExportParams {
  format?: 'pdf' | 'csv';
  search?: string;
  category_id?: string;
  type?: string;
  status?: string;
  use_case?: string;
  outlet_id?: string;
  /** 'category' renders one section per category instead of one flat table. */
  group_by?: 'category';
}

// ── Composite menu item types ─────────────────────────────────────────────────

export interface MenuItemIngredientInput {
  ingredient_name?: string;
  ingredient_sku?:  string;
  qty:    number;
  unit:   string;
  waste_percent?: number;
  notes?: string;
  purchase_price?:     number;
  purchase_unit?:      string;
  purchase_pack_size?: number;
  yield_pct?:          number;
  cost_price?:         number;
}

export interface MenuItemModifierOptionInput {
  name:             string;
  price_adjustment?: number;
  stock_sku?:        string;
  /** How much of stock_sku one choice takes. Without a unit it is in the item's stock unit. */
  deduction_qty?:    number;
  deduction_unit?:   string;
  is_default?:       boolean;
}

export interface MenuItemModifierInput {
  group_name:     string;
  /** preparation, accompaniment, choice, extra or removal; empty lets the name decide. */
  kind?:          string;
  is_required?:   boolean;
  min_selections?: number;
  max_selections?: number;
  options: MenuItemModifierOptionInput[];
}

export interface MenuItemCompositeRequest {
  sku?:          string;
  name:          string;
  category_name?: string;
  description?:  string;
  selling_price: number;
  tags?:         string[];
  is_perishable?: boolean;
  /** Never charged at POS even if a selling price exists (free accompaniments, supplies). */
  non_billable?: boolean;
  /** Excluded from all sales surfaces (POS, ordering); still stockable/purchasable. */
  not_for_sale?: boolean;
  /** Reusable menu component: may be picked as an ingredient in other recipes. */
  usable_in_recipes?: boolean;
  /** Content per portion (300 + 'ml' for a pot of tea) — required for other recipes
   *  to reference this item in ml/g lines (deduction + costing bridge through it). */
  unit_content_qty?: number;
  unit_content_uom?: string;
  image_url?:    string;
  /** Tax and KRA eTIMS fields, the same ones the plain item form saves. */
  tax_code_id?:       string;
  tax_inclusive?:     boolean;
  etims_item_cls_cd?: string;
  etims_pkg_unit_cd?: string;
  etims_qty_unit_cd?: string;
  servings?:     number;
  target_margin_percent?: number;
  prep_time_minutes?:     number;
  ingredients:   MenuItemIngredientInput[];
  modifiers?:    MenuItemModifierInput[];
}

export interface ReorderSeed {
  sku:           string;
  reorder_level: number;
  reorder_qty:   number;
  source:        string;
}

export interface MenuItemCompositeResult {
  item:           Item;
  recipe:         import('./recipes').Recipe;
  reorder_seeds?: ReorderSeed[];
  warnings?:      string[];
}

export interface ImportSheetResult {
  created: number;
  updated: number;
  failed:  number;
  /** Rows deliberately left out (e.g. WooCommerce variable-product parents). */
  skipped?: number;
  /** Set when the file was another system's export, e.g. "woocommerce". */
  source?: string;
  errors?: string[];
}

export interface BulkImportResult {
  items:     ImportSheetResult;
  recipes:   ImportSheetResult;
  modifiers: ImportSheetResult;
  stock:     ImportSheetResult;
}
