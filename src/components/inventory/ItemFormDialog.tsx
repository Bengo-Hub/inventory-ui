'use client';

import { Button, Card, CardContent, CardHeader, Input } from '@/components/ui/base';
import { InfoHint } from '@/components/ui/info-hint';
import { RecurrenceEditor, generateRecurrencePattern } from '@/components/inventory/RecurrenceEditor';
import { FoodCostBudgetBar } from '@/components/inventory/FoodCostBudgetBar';
import { RECIPE_GRID_HEADER, RecipeIngredientRow, ingredientCostForSubmit, ingredientLineForSubmit, recipeLineCost, type IngredientRowValue } from '@/components/inventory/RecipeIngredientRow';
import { convertQuantity, costPerBaseUnit, normalizeUnit, unitOptionsForBase } from '@/lib/units/convert';
import { EtimsCodeSelect } from '@/components/inventory/EtimsCodeSelect';
import { TaxCodeCombobox } from '@/components/inventory/TaxCodeCombobox';
import { kraItemType } from '@/lib/inventory/etims-item-type';
import { CreatableSelect } from '@/components/inventory/CreatableSelect';
import { BreakBulkSection } from '@/components/inventory/BreakBulkSection';
import { breakBulkFromMetadata, breakBulkToMetadata, mergeFormMetadata, type BreakBulkLink } from '@/lib/break-bulk';
import { SupplierFormDialog } from '@/components/inventory/SupplierFormDialog';
import { AddCategoryDialog } from '@/components/inventory/CategoryCombobox';
import { BrandCombobox, AddBrandDialog } from '@/components/inventory/BrandCombobox';
import { ModelCombobox, AddModelDialog, useItemModels } from '@/components/inventory/ModelCombobox';
import { UnitQuickCreateDialog } from '@/components/inventory/UnitQuickCreateDialog';
import { useBrands } from '@/hooks/useBrands';
import { useCreateSupplier, useSuppliers, useSupplierSearch } from '@/hooks/useSuppliers';
import { type CreateSupplierInput } from '@/lib/api/suppliers';
import { apiErrorMessage } from '@/lib/api/error-message';
import { ItemImagesManager } from '@/components/inventory/ItemImagesManager';
import { ItemVariantsSection, VariantOfNotice } from '@/components/inventory/ItemVariantsSection';
import { BarcodeScanButton } from '@/components/inventory/BarcodeScanner';
import { DuplicateNameWarning } from '@/components/inventory/DuplicateNameWarning';
import { ItemEcommerceFields, ecommerceValuesFromItem, ecommercePayload, type EcommerceFieldValues } from '@/components/inventory/ItemEcommerceFields';
import { useDuplicateNameWarning } from '@/hooks/useDuplicateNameWarning';
import { apiClient } from '@/lib/api/client';
import { useOutletStore } from '@/store/outlet';
import { gatedCatalogScope, nomenclatureFor, SERVICE_ITEM_USE_CASES } from '@/lib/use-case-nomenclature';
import { useSubscription } from '@/hooks/use-subscription';
import { type CreateItemInput, type Item, type ItemUseCase, type RecurrenceConfig, type MenuItemCompositeRequest, itemsApi, ITEM_USE_CASES, MEAL_PLANS } from '@/lib/api/items';
import { fetchRecipeBySku, type Recipe } from '@/lib/api/recipes';
import { DECIMAL_STEP, parseDecimal, roundDecimal } from '@/lib/utils';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDebouncedValue } from '@bengo-hub/shared-ui-lib/search';
import { ChevronDown, ChevronUp, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supplierOption } from '@/lib/supplier-balance';

interface Category {
  id: string;
  name: string;
  code?: string;
  slug?: string;
}

// Frontend type → allowed-category map. Categories are domain groupings (Beverages, Pizza,
// Events…) and only map cleanly to item type for events, so that is the one filter we apply;
// every other type shows all categories. The "Events & Experiences" category is seeded with
// code EVT / slug "events" (see cmd/seed/seed_categories.go).
const EVENT_CATEGORY_CODES = ['EVT'];
const EVENT_CATEGORY_SLUGS = ['events'];

function isEventCategory(c: Category): boolean {
  return (
    EVENT_CATEGORY_CODES.includes((c.code ?? '').toUpperCase()) ||
    EVENT_CATEGORY_SLUGS.includes((c.slug ?? '').toLowerCase())
  );
}

// Goods vs service category filtering — mirrors treasury-ui CreateItemModal (categoryKind /
// itemTypeKind) so both services offer the SAME categories for a given item type. Classification
// is deliberately conservative: a category only resolves to "service" when its code or name
// clearly says so; every freeform category (Beverages, Pizza, Stationery…) stays "both" and is
// visible for either kind. Selecting a GOODS type therefore hides clearly-service categories,
// and a SERVICE/VOUCHER type keeps service + freeform categories — without ever over-hiding a
// freeform grouping the user might legitimately want.
const SERVICE_CATEGORY_CODES = new Set(['CON', 'SRV', 'SVC']);
const SERVICE_NAME_RE = /service|consult|training|installation|maintenance|\bdesign\b|feasib|software|supervis|subscription|professional/;

function itemTypeKind(itemType?: string): 'goods' | 'service' {
  const t = (itemType ?? '').toUpperCase();
  return t === 'SERVICE' || t === 'VOUCHER' ? 'service' : 'goods';
}

function categoryKind(c: Category): 'goods' | 'service' | 'both' {
  if (SERVICE_CATEGORY_CODES.has((c.code ?? '').toUpperCase())) return 'service';
  if (SERVICE_NAME_RE.test((c.name ?? '').toLowerCase())) return 'service';
  return 'both';
}

/** True when a category is appropriate for the given item type (goods/service). */
function categoryMatchesType(c: Category, itemType?: string): boolean {
  const kind = categoryKind(c);
  return kind === 'both' || kind === itemTypeKind(itemType);
}

interface Unit {
  id: string;
  name: string;
  abbreviation: string;
  /** "count" (PIECE, BOX, TABLET, ...) vs weight/volume/length/area — see units.IsWholeUnitOnly. */
  type?: string;
}

interface TicketTier {
  name: string;
  price: number;
  capacity: number;
}

interface Props {
  orgSlug: string;
  item?: Item | null;
  defaultDate?: string;
  /** Seed the name in create mode (e.g. from a "Create <typed text>" inline-create flow). */
  initialName?: string;
  /** Lock the form to event editing: type fixed to SERVICE; category/unit/type read-only (predefined). */
  lockToEvent?: boolean;
  /**
   * When given, a matched duplicate becomes a "Use this instead" action that picks the
   * existing item and closes the form (e.g. ItemSearchInput's inline create). Omitted
   * elsewhere — the duplicate warning still shows, just without a pick affordance.
   */
  onSelectExisting?: (item: Item) => void;
  onClose: () => void;
  onSubmit: (data: CreateItemInput) => void;
  isPending: boolean;
}

const inputCls =
  'w-full rounded-lg border border-input bg-transparent px-4 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none';
const selectCls = `${inputCls} appearance-none`;

/** Unit conversion factor for display: 0.001, 1000, 0.5 (no float noise, no trailing zeros). */
function formatFactor(v: number): string {
  return String(Number(v.toPrecision(6)));
}

function toLocalDatetimeValue(iso?: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 16); // "YYYY-MM-DDTHH:mm"
}

export function ItemFormDialog({ orgSlug, item, defaultDate, initialName, lockToEvent, onSelectExisting, onClose, onSubmit, isPending }: Props) {
  // Selected-outlet use_case drives which item types / use-cases / sections are offered.
  // Event mode (the Events pages) is unrestricted: type is fixed to SERVICE regardless.
  const outletUseCase = useOutletStore((s) => s.outlet?.use_case);
  const { hasFeature } = useSubscription();
  const scope = gatedCatalogScope(lockToEvent ? null : outletUseCase, hasFeature('manufacturing'));
  const itemNoun = nomenclatureFor(outletUseCase).item;
  // Type options scoped to the outlet; always keep the item's own type when editing so an
  // out-of-scope legacy item stays editable.
  const baseTypes: string[] = lockToEvent ? ['SERVICE'] : scope.itemTypes;
  const typeOptions = item?.type && !baseTypes.includes(item.type) ? [item.type, ...baseTypes] : baseTypes;
  // Service type options: every services trade plus the hospitality bookables this outlet runs,
  // and always the item's own current value, so editing a service from any outlet never swaps
  // its type for the first option (a print job silently becoming "Retail" would hide it from
  // the print shop's till).
  const serviceTypeOptions = ITEM_USE_CASES.filter((u) =>
    SERVICE_ITEM_USE_CASES.includes(u.value) &&
    (!['HOSPITALITY_ROOM', 'HOSPITALITY_FACILITY', 'CONFERENCE'].includes(u.value) ||
      scope.itemUseCases.includes(u.value) || u.value === item?.use_case),
  );

  const [name, setName] = useState(item?.name ?? initialName ?? '');
  const [sku, setSku] = useState(item?.sku ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [type, setType] = useState<string>(
    item?.type ?? (lockToEvent ? 'SERVICE' : (scope.itemTypes[0] ?? 'GOODS')),
  );
  const [categoryId, setCategoryId] = useState(item?.category_id ?? '');
  const [unitId, setUnitId] = useState(item?.unit_id ?? '');
  // Brand (ItemBrand master) + free-text manufacturer/model — GOODS only. model names the
  // exact product variant (e.g. "HP 840 8/256") that serial units + warranties register against.
  const [brandId, setBrandId] = useState(item?.brand_id ?? '');
  const [manufacturer, setManufacturer] = useState(item?.manufacturer ?? '');
  const [model, setModel] = useState(item?.model ?? '');
  // Preferred supplier (procurement). preferredSupplierName seeds the combobox label in edit
  // mode before its page loads. addVendorOpen drives the inline "+ Add new vendor" dialog.
  const [preferredSupplierId, setPreferredSupplierId] = useState(item?.preferred_supplier_id ?? '');
  const [preferredSupplierName, setPreferredSupplierName] = useState(item?.preferred_supplier_name ?? '');
  const [addVendorOpen, setAddVendorOpen] = useState(false);
  const createSupplierMut = useCreateSupplier(orgSlug);
  const { data: preferredSuppliersPage } = useSuppliers(orgSlug);
  const searchPreferredSuppliers = useSupplierSearch(orgSlug);
  const [addCategoryOpen, setAddCategoryOpen] = useState(false);
  const [addUnitOpen, setAddUnitOpen] = useState(false);
  // "+ New brand" / "+ New model" (GOODS only) — dialogs rendered as siblings of the outer
  // <form> below, same reasoning as addCategoryOpen/addUnitOpen: see BrandCombobox's doc
  // comment for why they can't be self-contained inside BrandCombobox/ModelCombobox.
  const [addBrandOpen, setAddBrandOpen] = useState(false);
  const [addModelOpen, setAddModelOpen] = useState(false);
  const { data: brands } = useBrands(orgSlug);
  const { data: models } = useItemModels(orgSlug, brandId);
  const [barcode, setBarcode] = useState(item?.barcode ?? '');
  const [reorderLevel, setReorderLevel] = useState(String(item?.reorder_level ?? ''));
  const [reorderQty, setReorderQty] = useState(String(item?.reorder_quantity ?? ''));
  // Opening stock — create mode only. Seeds on-hand in the default warehouse as an
  // opening_balance adjustment; afterwards stock is managed via Adjustments / Stock Take.
  const [initialQty, setInitialQty] = useState('');
  // Cost is captured pack-aware: costPrice is what you PAY for packQty of packUnit
  // (e.g. 52.50 per 500 ml). The per-base-unit cost_price is derived on submit, so a
  // pack price is never stored as a per-unit cost. Prefill from the purchase fields
  // when present; otherwise the stored per-base-unit cost with a 1-unit basis.
  const itemHasPack = item?.purchase_price != null && item?.purchase_pack_size != null && item.purchase_pack_size > 0;
  const [costPrice, setCostPrice] = useState(
    itemHasPack ? String(item!.purchase_price) : item?.cost_price != null ? String(item.cost_price) : '',
  );
  const [packQty, setPackQty] = useState(itemHasPack ? String(item!.purchase_pack_size) : '1');
  // The pack this loose item is sold out of (metadata.break_bulk), for automatic pack opening at sale.
  const [breakBulk, setBreakBulk] = useState<BreakBulkLink | null>(() => breakBulkFromMetadata(item?.metadata));
  const [packUnit, setPackUnit] = useState(''); // '' = the item's own base unit
  // Content-per-unit bridge: one stock unit contains this much of the content unit
  // (750 ml whiskey bottle stocked in pieces → 750 + 'ml'). Lets ml/g recipe lines
  // (tots, pours) cost + deduct fractional stock units.
  const [unitContentQty, setUnitContentQty] = useState(item?.unit_content_qty != null ? String(item.unit_content_qty) : '');
  const [unitContentUom, setUnitContentUom] = useState(item?.unit_content_uom ?? 'ml');
  // Depletion behavior: default (recipes follow tenant policy) | tracked | non_depleting.
  const [stockTrackingMode, setStockTrackingMode] = useState<'default' | 'tracked' | 'non_depleting'>(item?.stock_tracking_mode ?? 'default');
  const [minSellingPrice, setMinSellingPrice] = useState(item?.min_selling_price != null ? String(item.min_selling_price) : '');
  const [maxSellingPrice, setMaxSellingPrice] = useState(item?.max_selling_price != null ? String(item.max_selling_price) : '');
  const [targetMargin, setTargetMargin] = useState(item?.target_margin_percent != null ? String(item.target_margin_percent) : '');
  const [taxCode, setTaxCode] = useState(item?.tax_code_id ?? '');
  const [taxInclusive, setTaxInclusive] = useState(item?.tax_inclusive ?? false);
  const [etimsClsCd, setEtimsClsCd] = useState(item?.etims_item_cls_cd ?? '');
  const [etimsPkgUnit, setEtimsPkgUnit] = useState(item?.etims_pkg_unit_cd ?? '');
  const [etimsQtyUnit, setEtimsQtyUnit] = useState(item?.etims_qty_unit_cd ?? '');
  const [requiresAge, setRequiresAge] = useState(item?.requires_age_verification ?? false);
  const [isControlledSubstance, setIsControlledSubstance] = useState(item?.is_controlled_substance ?? false);
  const [isPerishable, setIsPerishable] = useState(item?.is_perishable ?? false);
  const [trackLots, setTrackLots] = useState(item?.track_lots ?? false);
  // Never charged at the POS even if a selling price exists (free accompaniments,
  // supplies like tissue/packaging); stock still deducts on sale.
  const [nonBillable, setNonBillable] = useState(item?.non_billable ?? false);
  // Not for sale: stocked/purchased/counted like any item but hidden from EVERY
  // sales surface (POS terminal, back-office sales, ordering storefront) —
  // ingredients bought pre-portioned, cleaning supplies, internal consumables.
  const [notForSale, setNotForSale] = useState(item?.not_for_sale ?? false);
  // Reusable menu component: this RECIPE may be picked as an ingredient in OTHER
  // recipes (Black Tea inside an Iced Passion Tea). Needs a content-per-portion
  // declaration for ml/g lines to cost + deduct fractions of a portion.
  const [usableInRecipes, setUsableInRecipes] = useState(item?.usable_in_recipes ?? false);
  const [trackSerial, setTrackSerial] = useState(item?.track_serial_numbers ?? false);
  const [shelfLifeDays, setShelfLifeDays] = useState(item?.shelf_life_days != null ? String(item.shelf_life_days) : '');
  const [barcodeType, setBarcodeType] = useState(item?.barcode_type ?? '');
  const [weightKg, setWeightKg] = useState(item?.weight_kg != null ? String(item.weight_kg) : '');
  const [dimLength, setDimLength] = useState(item?.dimensions_cm?.length != null ? String(item.dimensions_cm.length) : '');
  const [dimWidth, setDimWidth] = useState(item?.dimensions_cm?.width != null ? String(item.dimensions_cm.width) : '');
  const [dimHeight, setDimHeight] = useState(item?.dimensions_cm?.height != null ? String(item.dimensions_cm.height) : '');
  const [durationMinutes, setDurationMinutes] = useState(item?.duration_minutes != null ? String(item.duration_minutes) : '');
  const [isActive, setIsActive] = useState(item?.is_active !== false);

  // E-commerce / marketplace attributes (GTIN, MPN, condition, SEO, customs, returns).
  // Held as one grouped value object rendered by the collapsible ItemEcommerceFields section.
  const [ecommerce, setEcommerce] = useState<EcommerceFieldValues>(() => ecommerceValuesFromItem(item));

  // Image — primary image URL (mirrored to image_url). The multi-image gallery is managed
  // by ItemImagesManager; this holds the create-mode single-image fallback / primary URL.
  const [imageUrl, setImageUrl] = useState(item?.image_url ?? '');

  // Event fields
  const [eventStartAt, setEventStartAt] = useState(toLocalDatetimeValue(item?.event_start_at ?? defaultDate));
  const [eventEndAt, setEventEndAt] = useState(toLocalDatetimeValue(item?.event_end_at));
  const [eventVenue, setEventVenue] = useState(item?.event_venue ?? '');
  const [totalCapacity, setTotalCapacity] = useState(item?.total_capacity != null ? String(item.total_capacity) : '');

  // Hospitality fields (SERVICE items: rooms / facilities / amenities). Default to the
  // outlet's item use_case (e.g. services → SALON_SERVICE) so new entries are scoped.
  const [useCase, setUseCase] = useState<ItemUseCase>(
    item?.use_case ?? (scope.defaultItemUseCase ?? 'RETAIL'),
  );
  const [mealPlan, setMealPlan] = useState<string>(item?.meal_plan ?? '');
  const [occupancyBasis, setOccupancyBasis] = useState<string>(item?.occupancy_basis ?? '');
  const [maxAdults, setMaxAdults] = useState(item?.max_adults != null ? String(item.max_adults) : '');
  const [maxChildren, setMaxChildren] = useState(item?.max_children != null ? String(item.max_children) : '');
  const [singleSupplement, setSingleSupplement] = useState(item?.single_supplement != null ? String(item.single_supplement) : '');
  const [extraBedAllowed, setExtraBedAllowed] = useState(item?.extra_bed_allowed ?? false);

  // Ticket tiers (stored in metadata.ticket_tiers)
  const existingTiers: TicketTier[] = (item?.metadata?.ticket_tiers as TicketTier[]) ?? [];
  const [tiers, setTiers] = useState<TicketTier[]>(existingTiers);

  // Structured recurrence config
  const existingRc = item?.metadata?.recurrence_config as RecurrenceConfig | undefined;
  const [recurrenceConfig, setRecurrenceConfig] = useState<RecurrenceConfig | null>(
    (item?.metadata?.is_recurring && existingRc) ? existingRc : null
  );

  // Recipe fields — shown when type === 'RECIPE'
  const [sellingPrice, setSellingPrice] = useState('');
  const [servings, setServings] = useState('1');
  const [recipeIngredients, setRecipeIngredients] = useState<IngredientRowValue[]>([]);
  // Expanded by default — Selling Price lives inside this section and must not be hidden
  // behind an extra click (recipes/menu items are sellable just like goods/equipment).
  const [recipeOpen, setRecipeOpen] = useState(true);
  const queryClient = useQueryClient();
  const compositeMut = useMutation({
    mutationFn: (payload: MenuItemCompositeRequest) => itemsApi.createMenuItemComposite(orgSlug, payload),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['items', orgSlug] });
      queryClient.invalidateQueries({ queryKey: ['recipes', orgSlug] });
      // Refresh the item-detail + BOM views when a recipe is edited from the detail page.
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
      // This dialog's OWN recipe-hydration query (see `recipeData` below) was never
      // invalidated on save — reopening Edit on the same recipe within its 5-minute
      // staleTime served the cached PRE-save ingredients, which looked identical to "my
      // ingredient edits reverted to the original after saving". Every other consumer of
      // this recipe (the BOM card, the recipe view page) reads it under the 'catalog'/
      // 'recipes' prefixes invalidated above; only this dialog's own key needed adding.
      queryClient.invalidateQueries({ queryKey: ['item-form-recipe', orgSlug] });
      if (data.warnings?.length) {
        toast.warning(data.warnings.join('; '));
      } else {
        toast.success('Menu item created');
      }
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const isRecipe = type === 'RECIPE';
  // Event mode (the dedicated Events pages pass lockToEvent): type is fixed to SERVICE and the
  // category is preset to "Events & Experiences". isStockable gates goods-only fields (cost,
  // reorder, perishable/lot/age) so they don't render for services/events/vouchers.
  const isEventMode = !!lockToEvent;
  const isStockable = ['GOODS', 'INGREDIENT', 'EQUIPMENT'].includes(type);
  // Sum of per-line costs with each line's qty converted to the ingredient's base unit —
  // must match the row's Line column exactly (100 ml against a per-L cost = 0.1 × cost/L).
  const batchCost = recipeIngredients.reduce((sum, row) => sum + (recipeLineCost(row) ?? 0), 0);

  useEffect(() => {
    if (item) {
      setName(item.name);
      setSku(item.sku);
      setDescription(item.description ?? '');
      setType(item.type);
      setCategoryId(item.category_id ?? '');
      setUnitId(item.unit_id ?? '');
      setBrandId(item.brand_id ?? '');
      setManufacturer(item.manufacturer ?? '');
      setModel(item.model ?? '');
      setPreferredSupplierId(item.preferred_supplier_id ?? '');
      setPreferredSupplierName(item.preferred_supplier_name ?? '');
      setBarcode(item.barcode ?? '');
      setReorderLevel(String(item.reorder_level ?? ''));
      setReorderQty(String(item.reorder_quantity ?? ''));
      const hasPack = item.purchase_price != null && item.purchase_pack_size != null && item.purchase_pack_size > 0;
      setCostPrice(hasPack ? String(item.purchase_price) : item.cost_price != null ? String(item.cost_price) : '');
      setPackQty(hasPack ? String(item.purchase_pack_size) : '1');
      setPackUnit('');
      setUnitContentQty(item.unit_content_qty != null ? String(item.unit_content_qty) : '');
      setUnitContentUom(item.unit_content_uom ?? 'ml');
      setStockTrackingMode(item.stock_tracking_mode ?? 'default');
      setMinSellingPrice(item.min_selling_price != null ? String(item.min_selling_price) : '');
      setMaxSellingPrice(item.max_selling_price != null ? String(item.max_selling_price) : '');
      // Selling Price is shared state with the RECIPE flow (mutually exclusive types, see
      // declaration above) — only hydrate it here for the non-RECIPE sellable types; RECIPE
      // hydrates it separately from the fetched recipe record once that query resolves.
      if (['GOODS', 'EQUIPMENT', 'INGREDIENT', 'SERVICE', 'VOUCHER'].includes(item.type)) {
        setSellingPrice(
          item.max_selling_price != null
            ? String(item.max_selling_price)
            : item.selling_price != null
              ? String(item.selling_price)
              : ''
        );
      }
      setTargetMargin(item.target_margin_percent != null ? String(item.target_margin_percent) : '');
      setTaxCode(item.tax_code_id ?? '');
      setTaxInclusive(item.tax_inclusive ?? false);
      setEtimsClsCd(item.etims_item_cls_cd ?? '');
      setEtimsPkgUnit(item.etims_pkg_unit_cd ?? '');
      setEtimsQtyUnit(item.etims_qty_unit_cd ?? '');
      setRequiresAge(item.requires_age_verification);
      setIsControlledSubstance(item.is_controlled_substance ?? false);
      setIsPerishable(item.is_perishable);
      setTrackLots(item.track_lots);
      setNonBillable(item.non_billable ?? false);
      setNotForSale(item.not_for_sale ?? false);
      setUsableInRecipes(item.usable_in_recipes ?? false);
      setTrackSerial(item.track_serial_numbers ?? false);
      setShelfLifeDays(item.shelf_life_days != null ? String(item.shelf_life_days) : '');
      setBarcodeType(item.barcode_type ?? '');
      setWeightKg(item.weight_kg != null ? String(item.weight_kg) : '');
      setDimLength(item.dimensions_cm?.length != null ? String(item.dimensions_cm.length) : '');
      setDimWidth(item.dimensions_cm?.width != null ? String(item.dimensions_cm.width) : '');
      setDimHeight(item.dimensions_cm?.height != null ? String(item.dimensions_cm.height) : '');
      setDurationMinutes(item.duration_minutes != null ? String(item.duration_minutes) : '');
      setIsActive(item.is_active !== false);
      setEcommerce(ecommerceValuesFromItem(item));
      setImageUrl(item.image_url ?? '');
      setEventStartAt(toLocalDatetimeValue(item.event_start_at));
      setEventEndAt(toLocalDatetimeValue(item.event_end_at));
      setEventVenue(item.event_venue ?? '');
      setTotalCapacity(item.total_capacity != null ? String(item.total_capacity) : '');
      setUseCase(item.use_case ?? 'RETAIL');
      setMealPlan(item.meal_plan ?? '');
      setOccupancyBasis(item.occupancy_basis ?? '');
      setMaxAdults(item.max_adults != null ? String(item.max_adults) : '');
      setMaxChildren(item.max_children != null ? String(item.max_children) : '');
      setSingleSupplement(item.single_supplement != null ? String(item.single_supplement) : '');
      setExtraBedAllowed(item.extra_bed_allowed ?? false);
      const trs = (item.metadata?.ticket_tiers as TicketTier[]) ?? [];
      setTiers(trs);
      const rc = item.metadata?.recurrence_config as RecurrenceConfig | undefined;
      setRecurrenceConfig((item.metadata?.is_recurring && rc) ? rc : null);
      setBreakBulk(breakBulkFromMetadata(item.metadata));
    }
  }, [item]);

  // Categories + units are scoped to the outlet's use_case (untagged rows are
  // universal) so a pharmacy outlet never sees food categories or culinary units.
  const { data: categories } = useQuery<Category[]>({
    queryKey: ['categories', orgSlug, outletUseCase ?? 'all'],
    queryFn: async () => {
      const res = await apiClient.get<{ data: Category[]; total: number } | Category[]>(
        `/api/v1/${orgSlug}/inventory/categories`,
        outletUseCase ? { use_case: outletUseCase } : undefined,
      );
      return Array.isArray(res) ? res : (res as { data: Category[] }).data ?? [];
    },
    placeholderData: [],
  });

  const { data: units } = useQuery<Unit[]>({
    queryKey: ['units', orgSlug, outletUseCase ?? 'all'],
    queryFn: () => apiClient.get<Unit[]>(
      `/api/v1/${orgSlug}/inventory/units`,
      outletUseCase ? { use_case: outletUseCase } : undefined,
    ),
    placeholderData: [],
  });

  // Abbreviation of the selected base unit (e.g. "L", "kg"), shown as a suffix on
  // quantity fields so opening stock / reorder values read in the right unit.
  const selectedUnit = (units ?? []).find((u) => u.id === unitId);
  // Editing an existing item's stock unit: the server rescales stock, costs and prices. Same-
  // dimension changes (g to kg) convert by a known factor; others need the user's factor.
  const [rescaleOldPerNew, setRescaleOldPerNew] = useState('');
  const unitChange = useMemo(() => {
    if (!item?.unit_id || !unitId || unitId === item.unit_id) return null;
    const from = (units ?? []).find((u) => u.id === item.unit_id)?.abbreviation;
    const to = selectedUnit?.abbreviation;
    if (!from || !to) return null;
    return { from, to, factor: convertQuantity(1, from, to) };
  }, [item?.unit_id, unitId, units, selectedUnit]);
  const unitAbbr = selectedUnit?.abbreviation ?? '';
  // "count"-type units (PIECE, BOX, TABLET, ...) are discrete — a phone/box/tablet can never be
  // a fraction, unlike weight/volume/length units where decimals are normal. Matches the
  // backend's own whole-unit validation (units.IsWholeUnitOnly) so the form can't submit
  // something the API will now reject anyway.
  const unitIsWholeOnly = selectedUnit?.type === 'count';

  // Editing a RECIPE: load its recipe so the Selling Price, Servings, and ingredient rows
  // hydrate from the saved BOM instead of showing an empty section (the recipe's fields live
  // on the recipe record, not the item, so they must be fetched separately). Failures degrade
  // silently — the section simply starts empty. Resubmitting keeps them via the composite path.
  const { data: recipeData } = useQuery<Recipe | null>({
    queryKey: ['item-form-recipe', orgSlug, item?.sku],
    queryFn: () => fetchRecipeBySku(orgSlug, item!.sku),
    enabled: !!item && item.type === 'RECIPE',
    retry: false,
  });

  // What eTIMS will do with this item, shown under the eTIMS fields. A production recipe
  // (kind bom) holds stock and registers as a finished product; a menu recipe as a service.
  const kraType = kraItemType(type, recipeData?.kind === 'bom');
  // With no class of its own the item registers with its category's class, so say which.
  const classPlaceholder = item?.etims_item_cls_source === 'category' && item.etims_item_cls_effective
    ? `From the category: ${item.etims_item_cls_effective}`
    : 'Default: general goods (1000000000)';

  // Guards the hydration below to run ONCE per recipe. `units` starts as `placeholderData: []`
  // until its own fetch lands — a moment (or more, if it's still loading when the user opens the
  // dialog) after `recipeData` resolves — and was previously a second dependency-array trigger
  // that re-ran the WHOLE hydration below, unconditionally overwriting `recipeIngredients` from
  // the ORIGINAL server snapshot. Any qty/unit/etc. edit made in that gap was silently wiped —
  // live-reported as "editing a recipe ingredient's unit/qty doesn't stick, the original comes
  // back after saving" (the edit never survived to be submitted in the first place). Once a
  // recipe has been hydrated, a later `units` resolution only backfills each row's still-missing
  // `base_unit` (needed for unit-conversion/costing) — it never touches qty/unit/name again.
  const hydratedRecipeSkuRef = useRef<string | null>(null);
  useEffect(() => {
    if (!recipeData) return;
    if (hydratedRecipeSkuRef.current === recipeData.sku) {
      if ((units ?? []).length === 0) return;
      setRecipeIngredients((prev) => prev.map((row) => {
        if (row.base_unit || !row.ingredient_sku) return row;
        const ing = (recipeData.ingredients ?? []).find((i) => i.item_sku === row.ingredient_sku);
        const baseAbbr = ing?.item_unit_id ? units?.find((u) => u.id === ing.item_unit_id)?.abbreviation : undefined;
        return baseAbbr ? { ...row, base_unit: baseAbbr, cost_basis_unit: row.cost_basis_unit || baseAbbr } : row;
      }));
      return;
    }
    hydratedRecipeSkuRef.current = recipeData.sku;
    if (recipeData.selling_price != null) setSellingPrice(String(recipeData.selling_price));
    if (recipeData.output_qty) setServings(String(recipeData.output_qty));
    if (recipeData.target_margin_percent != null && targetMargin === '') {
      setTargetMargin(String(recipeData.target_margin_percent));
    }
    const rows: IngredientRowValue[] = (recipeData.ingredients ?? []).map((ing) => {
      // The ingredient's own base/stock unit — cost_price is expressed per this unit and the
      // Line column converts the line qty back to it. Resolve the abbreviation from the units list.
      const baseAbbr = ing.item_unit_id
        ? (units ?? []).find((u) => u.id === ing.item_unit_id)?.abbreviation
        : undefined;
      return {
        ingredient_name: ing.item_name,
        ingredient_sku: ing.item_sku ?? '',
        qty: ing.quantity,
        unit: ing.unit_of_measure || baseAbbr || 'g',
        waste_percent: ing.waste_percent ?? 0,
        notes: ing.notes ?? '',
        base_unit: baseAbbr,
        // Content-per-unit bridge from the ingredient item (700 ml/btl). Without it a
        // hydrated ml-line against a btl-stocked bottle false-flags "can't deduct" AND
        // miscosts (30 ml × per-btl cost instead of 30/700 of it) — the fresh-pick path
        // (ItemSearchInput) always carried these; the edit hydration must too.
        unit_content_qty: ing.item_unit_content_qty ?? null,
        unit_content_uom: ing.item_unit_content_uom ?? null,
        // Per-base-unit EP cost carried by the recipe read — feeds the Line/batch cost.
        cost_price: ing.item_cost_price ?? undefined,
        // Seed the cost basis as "per 1 base unit" so the EP Cost field shows the real
        // figure (not 0.00) and a later edit (withDerivedCost re-derivation) reproduces
        // the same cost_price instead of clearing it.
        cost_entered: ing.item_cost_price ?? undefined,
        cost_basis_qty: 1,
        cost_basis_unit: baseAbbr,
        unit_touched: true,
      };
    });
    setRecipeIngredients(rows);
    if (rows.length > 0) setRecipeOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipeData, units]);

  // Duplicate-name warning — debounced server search (items can number in the
  // thousands, so unlike suppliers/units/categories we can't hold the full list
  // client-side) scoped to the item's own type so a Goods item isn't flagged
  // against an unrelated Service of the same name.
  const dupSearch = useDebouncedValue(name.trim());
  const { data: dupCandidates } = useQuery<Item[]>({
    queryKey: ['item-dup-check', orgSlug, dupSearch, type],
    queryFn: async ({ signal }) => {
      const res = await apiClient.get<{ data: Item[]; total: number } | Item[]>(
        `/api/v1/${orgSlug}/inventory/items`,
        { search: dupSearch, type },
        { signal },
      );
      return Array.isArray(res) ? res : (res as { data: Item[] }).data ?? [];
    },
    enabled: !!orgSlug && dupSearch.length >= 2,
    placeholderData: [],
    staleTime: 15_000,
  });
  const dupMatches = useDuplicateNameWarning(dupCandidates, name, { excludeId: item?.id });

  // Duplicate-SKU check — unlike the name warning above this is a hard block, not just an
  // informational banner: (tenant_id, sku) is a real unique DB constraint (see inventory-api's
  // items.Service.CreateItem / DuplicateSKUError), so submitting a taken SKU always 409s. Found
  // live on boi-enterprises' Add Product (raw "duplicate key value violates unique constraint
  // item_tenant_id_sku" reaching the UI) — this catches it before submit instead. Exact lookup
  // (not the fuzzy name search above) since SKU matching is exact-or-nothing.
  const skuCheckValue = useDebouncedValue(sku.trim());
  // GET /inventory/items/{sku} is the stock-AVAILABILITY endpoint (see inventory-api's
  // GetStockAvailability/StockAvailability), not a full item lookup — it responds with
  // `item_id`, never `id`. This was previously mistyped as `Item` and compared via
  // `skuConflict.id`, which is always `undefined` — so on every EDIT of an existing item,
  // `undefined !== item.id` was always true, permanently marking the item's own unchanged
  // SKU as "taken by someone else" and disabling Save. Only the SKU field itself (which the
  // user could set to something not-yet-taken) could ever clear it — a real, live-blocking
  // bug on catalog item editing. Also skip the check entirely when the SKU hasn't actually
  // changed from the item being edited — nothing to conflict with, and it saves a request on
  // every dialog open.
  const { data: skuConflict, isFetching: skuCheckLoading } = useQuery<{ item_id: string; sku: string } | null>({
    queryKey: ['item-sku-check', orgSlug, skuCheckValue],
    queryFn: async ({ signal }) => {
      try {
        return await apiClient.get<{ item_id: string; sku: string }>(
          `/api/v1/${orgSlug}/inventory/items/${encodeURIComponent(skuCheckValue)}`,
          undefined,
          { signal },
        );
      } catch (err: unknown) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 404) return null;
        throw err;
      }
    },
    enabled: !!orgSlug && skuCheckValue.length > 0 && skuCheckValue !== item?.sku,
    staleTime: 10_000,
  });
  const skuTaken = !!skuConflict && skuConflict.item_id !== item?.id;

  // In event mode show only event categories; fall back to all if the tenant has none seeded.
  // Otherwise filter to the selected item type's kind (goods/service) so the dropdown only offers
  // categories that apply to that type — matching treasury-ui. Freeform categories are "both" and
  // stay visible for either kind, so this never empties the list for a normal catalogue.
  const eventCategories = categories?.filter(isEventCategory) ?? [];
  const visibleCategories = isEventMode
    ? (eventCategories.length > 0 ? eventCategories : categories)
    : (categories ?? []).filter((c) => categoryMatchesType(c, type));

  // Preset the "Events & Experiences" category for a new event once categories have loaded.
  useEffect(() => {
    if (!isEventMode || item || categoryId) return;
    const evt = categories?.find(isEventCategory);
    if (evt) setCategoryId(evt.id);
  }, [isEventMode, item, categories, categoryId]);

  // When the item type flips goods↔service, drop a now-incompatible category selection so the
  // form can't submit a service category on a goods item (or vice-versa). Freeform ("both")
  // categories always match, so an ordinary selection is never cleared.
  useEffect(() => {
    if (isEventMode || !categoryId) return;
    const chosen = categories?.find((c) => c.id === categoryId);
    if (chosen && !categoryMatchesType(chosen, type)) setCategoryId('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, isEventMode]);

  function addTier() {
    setTiers((prev) => [...prev, { name: '', price: 0, capacity: 0 }]);
  }

  function removeTier(i: number) {
    setTiers((prev) => prev.filter((_, idx) => idx !== i));
  }

  function updateTier(i: number, field: keyof TicketTier, value: string | number) {
    setTiers((prev) => prev.map((t, idx) => idx === i ? { ...t, [field]: value } : t));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (minSellingPrice !== '' && maxSellingPrice !== '' && parseFloat(minSellingPrice) > parseFloat(maxSellingPrice)) {
      toast.error('Min selling price cannot exceed max selling price.');
      return;
    }
    if (unitIsWholeOnly && initialQty !== '' && parseDecimal(initialQty) !== Math.trunc(parseDecimal(initialQty))) {
      toast.error(`Initial stock must be a whole number for ${selectedUnit?.name ?? 'this unit'} — it's a count-based unit.`);
      return;
    }

    // Ticket tiers can never allocate more seats than the event's total capacity.
    if (type === 'SERVICE') {
      const totalCap = totalCapacity !== '' ? parseInt(totalCapacity, 10) || 0 : 0;
      const allocated = tiers.reduce((sum, t) => sum + (t.capacity || 0), 0);
      if (totalCap > 0 && allocated > totalCap) {
        toast.error(`Ticket tiers total ${allocated} seats but the event capacity is only ${totalCap}. Reduce tier capacities.`);
        return;
      }
    }

    // Composite path: RECIPE type with ingredients defined inline. Non-billable
    // accompaniments legitimately have no selling price, so the flag alone also
    // routes here (price defaults to 0 — the POS never charges these anyway).
    if (isRecipe && recipeIngredients.length > 0 && (sellingPrice || nonBillable)) {
      compositeMut.mutate({
        name: name.trim(),
        sku: sku.trim() || undefined,
        description: description.trim() || undefined,
        category_name: categories?.find((c) => c.id === categoryId)?.name,
        selling_price: sellingPrice !== '' ? parseDecimal(sellingPrice) : 0,
        non_billable: nonBillable,
        not_for_sale: notForSale,
        usable_in_recipes: usableInRecipes,
        // Content per portion — how much one portion contains (300 ml pot of tea);
        // lets OTHER recipes reference this item in ml/g lines.
        unit_content_qty: usableInRecipes && unitContentQty !== '' ? parseFloat(unitContentQty) || 0 : undefined,
        unit_content_uom: usableInRecipes && unitContentQty !== '' && parseFloat(unitContentQty) > 0 ? unitContentUom : undefined,
        servings: parseDecimal(servings, 1),
        tags: [],
        is_perishable: isPerishable,
        image_url: imageUrl || undefined,
        // Same tax and eTIMS fields as the plain save below, so editing a recipe keeps them.
        tax_code_id: taxCode.trim() || undefined,
        tax_inclusive: taxInclusive,
        etims_item_cls_cd: etimsClsCd.trim() || undefined,
        etims_pkg_unit_cd: etimsPkgUnit.trim() || undefined,
        etims_qty_unit_cd: etimsQtyUnit.trim() || undefined,
        ingredients: recipeIngredients.map((row) => {
          // Convert the line to the ingredient's base unit (e.g. 2.5 ml → 0.0025 L) so it
          // costs correctly against the per-base-unit cost. Cost fields carry the derived
          // per-base-unit EP cost plus the purchase pack as entered (52.50 per 500 ml).
          const { qty, unit } = ingredientLineForSubmit(row);
          return {
            ingredient_name: row.ingredient_name,
            ingredient_sku:  row.ingredient_sku || undefined,
            qty,
            unit,
            waste_percent:   row.waste_percent || 0,
            notes:           row.notes || undefined,
            ...ingredientCostForSubmit(row),
          };
        }),
      });
      return;
    }

    if (breakBulk && !(breakBulk.units_per_parent > 1)) {
      toast.error('Enter how many loose units one pack holds (more than 1), or remove the pack link.');
      return;
    }
    // inventory-api replaces metadata as a whole, so keep what the item already holds (variant
    // links, tax code source and anything else this form does not edit) and replace only the
    // keys this form owns.
    const metadata = mergeFormMetadata(
      item?.metadata,
      ['ticket_tiers', 'is_recurring', 'recurrence_config', 'recurrence_pattern', 'break_bulk'],
      { break_bulk: isStockable ? breakBulkToMetadata(breakBulk) : undefined },
    );
    if (type === 'SERVICE') {
      if (tiers.length > 0) metadata.ticket_tiers = tiers;
      if (recurrenceConfig) {
        metadata.is_recurring = true;
        metadata.recurrence_config = recurrenceConfig;
        metadata.recurrence_pattern = generateRecurrencePattern(recurrenceConfig);
      }
    }

    onSubmit({
      name: name.trim(),
      sku: sku.trim() || undefined,
      description: description.trim() || undefined,
      type,
      category_id: categoryId || undefined,
      // Brand / manufacturer / model — GOODS only. brand_id assigns the ItemBrand; manufacturer
      // and model are per-item free text (hydrated from the item on edit so an unchanged value
      // persists, an emptied one clears server-side).
      brand_id: type === 'GOODS' && brandId ? brandId : undefined,
      manufacturer: type === 'GOODS' ? (manufacturer.trim() || undefined) : undefined,
      model: type === 'GOODS' ? (model.trim() || undefined) : undefined,
      // Preferred supplier: send the chosen uuid; when editing and cleared, send the nil UUID
      // so the backend explicitly unassigns it (nil/omitted would leave it untouched). On
      // create, omit when empty.
      preferred_supplier_id: preferredSupplierId
        ? preferredSupplierId
        : item
          ? '00000000-0000-0000-0000-000000000000'
          : undefined,
      unit_id: unitId || undefined,
      // Cross-dimension stock-unit change (g to pc): how many old units make one new unit, so the
      // server can carry stock, costs and prices across. Same-dimension changes convert themselves.
      rescale_old_per_new:
        unitChange && unitChange.factor == null && rescaleOldPerNew !== '' ? parseDecimal(rescaleOldPerNew) : undefined,
      barcode: barcode.trim() || undefined,
      // Opening stock is a create-time seed only — on edit, stock is changed via Adjustments /
      // Stock Take so the ledger stays the single source of truth (avoids double-counting).
      initial_quantity: !item && isStockable && initialQty !== '' ? parseDecimal(initialQty) : undefined,
      reorder_level: reorderLevel ? parseInt(reorderLevel, 10) : undefined,
      reorder_quantity: reorderQty ? parseInt(reorderQty, 10) : undefined,
      // cost_price is the derived per-base-unit EP cost; the purchase fields record the
      // pack as entered (price, size in base units, human label) so the derivation is
      // reproducible and the recipe builder can prefill the same basis.
      cost_price: costNum ?? undefined,
      purchase_price: isStockable && enteredCostNum != null ? enteredCostNum : undefined,
      purchase_pack_size: isStockable && enteredCostNum != null && packSizeInBase != null && packSizeInBase > 0 ? packSizeInBase : undefined,
      purchase_unit: isStockable && enteredCostNum != null && packUnitEff
        ? (packIsUnitCost ? packUnitEff : `${packQtyNum} ${packUnitEff}`)
        : undefined,
      // Content-per-unit: on edit, an emptied qty sends 0 to explicitly clear the bridge.
      // Applies to stockables AND reusable recipes (content per portion).
      unit_content_qty: (isStockable || isRecipe) && unitContentQty !== ''
        ? parseFloat(unitContentQty) || 0
        : (item && (isStockable || isRecipe) && item.unit_content_qty != null ? 0 : undefined),
      unit_content_uom: (isStockable || isRecipe) && unitContentQty !== '' && parseFloat(unitContentQty) > 0 ? unitContentUom : undefined,
      usable_in_recipes: isRecipe ? usableInRecipes : undefined,
      not_for_sale: notForSale,
      stock_tracking_mode: stockTrackingMode !== 'default' || item ? stockTrackingMode : undefined,
      // Retail/Wholesale are optional overrides — left blank, both default to the mandatory
      // Selling Price above (GOODS/EQUIPMENT only; sellingPrice is empty for other types).
      min_selling_price: minSellingPrice !== ''
        ? parseDecimal(minSellingPrice)
        : (sellingPrice !== '' ? parseDecimal(sellingPrice) : undefined),
      max_selling_price: maxSellingPrice !== ''
        ? parseDecimal(maxSellingPrice)
        : (sellingPrice !== '' ? parseDecimal(sellingPrice) : undefined),
      target_margin_percent: targetMargin !== '' ? parseDecimal(targetMargin) : undefined,
      tax_code_id: taxCode.trim() || undefined,
      tax_inclusive: taxInclusive,
      etims_item_cls_cd: etimsClsCd.trim() || undefined,
      // The package unit field is hidden for a service, so nothing is sent for it.
      etims_pkg_unit_cd: type !== 'SERVICE' ? (etimsPkgUnit.trim() || undefined) : undefined,
      etims_qty_unit_cd: etimsQtyUnit.trim() || undefined,
      barcode_type: barcodeType || undefined,
      requires_age_verification: requiresAge,
      is_controlled_substance: isControlledSubstance,
      is_perishable: isPerishable,
      track_lots: trackLots,
      non_billable: nonBillable,
      track_serial_numbers: trackSerial,
      shelf_life_days: shelfLifeDays !== '' ? parseInt(shelfLifeDays, 10) : undefined,
      weight_kg: weightKg !== '' ? parseDecimal(weightKg) : undefined,
      dimensions_cm: (dimLength !== '' || dimWidth !== '' || dimHeight !== '')
        ? {
            ...(dimLength !== '' ? { length: parseDecimal(dimLength) } : {}),
            ...(dimWidth !== '' ? { width: parseDecimal(dimWidth) } : {}),
            ...(dimHeight !== '' ? { height: parseDecimal(dimHeight) } : {}),
          }
        : undefined,
      duration_minutes: isService && durationMinutes !== '' ? parseInt(durationMinutes, 10) : undefined,
      is_active: isActive,
      image_url: imageUrl || undefined,
      metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
      total_capacity: totalCapacity ? parseInt(totalCapacity, 10) : undefined,
      event_start_at: eventStartAt ? new Date(eventStartAt).toISOString() : undefined,
      event_end_at: eventEndAt ? new Date(eventEndAt).toISOString() : undefined,
      event_venue: eventVenue.trim() || undefined,
      // Use-case tag: SERVICE items carry the chosen hospitality/service use_case; other
      // items inherit the outlet's default (e.g. pharmacy goods → PHARMACY) so they surface
      // on the right per-use-case page. RETAIL is the backend default, so it's left implicit.
      use_case: isService
        ? (serviceTypeOptions.some((o) => o.value === useCase) ? useCase : 'PROFESSIONAL_SERVICE')
        : (!isEventMode && scope.defaultItemUseCase && scope.defaultItemUseCase !== 'RETAIL' ? scope.defaultItemUseCase : undefined),
      meal_plan: isService && useCase === 'HOSPITALITY_ROOM' && mealPlan ? (mealPlan as CreateItemInput['meal_plan']) : undefined,
      occupancy_basis: isService && useCase === 'HOSPITALITY_ROOM' && occupancyBasis ? (occupancyBasis as CreateItemInput['occupancy_basis']) : undefined,
      max_adults: isService && useCase === 'HOSPITALITY_ROOM' && maxAdults ? parseInt(maxAdults, 10) : undefined,
      max_children: isService && useCase === 'HOSPITALITY_ROOM' && maxChildren ? parseInt(maxChildren, 10) : undefined,
      single_supplement: isService && useCase === 'HOSPITALITY_ROOM' && singleSupplement ? parseDecimal(singleSupplement) : undefined,
      extra_bed_allowed: isService && useCase === 'HOSPITALITY_ROOM' ? extraBedAllowed : undefined,
      // E-commerce / marketplace attributes (flows into both create and update).
      ...ecommercePayload(ecommerce),
    });
  }

  const isService = type === 'SERVICE';
  // Selling-price guardrail helpers (GOODS/EQUIPMENT): live margin→price hint + min≤max check.
  const minNum = minSellingPrice !== '' ? parseFloat(minSellingPrice) : null;
  const maxNum = maxSellingPrice !== '' ? parseFloat(maxSellingPrice) : null;
  const minMaxInvalid = minNum != null && maxNum != null && minNum > maxNum;
  const marginNum = targetMargin !== '' ? parseFloat(targetMargin) : null;
  // Pack-aware cost derivation: entered price ÷ pack size expressed in the item's base
  // unit (52.50 per 500 ml → 0.105/ml). Falls back to the raw price when the pack can't
  // be converted (no unit picked, unknown unit, cross-dimension).
  const enteredCostNum = costPrice !== '' ? parseDecimal(costPrice) : null;
  const packQtyNum = packQty !== '' ? parseDecimal(packQty, 1) : 1;
  // The pack is always expressed in the item's own unit when one is selected above —
  // the cost row never asks for a unit twice. The unit picker only appears while the
  // item has no unit yet (and picking there back-fills the Unit field).
  const packUnitEff = unitAbbr || packUnit;
  const packIsUnitCost = packQtyNum === 1;
  const costNum =
    enteredCostNum != null
      ? costPerBaseUnit(enteredCostNum, packQtyNum, packUnitEff, unitAbbr) ?? enteredCostNum
      : null;
  const packSizeInBase =
    enteredCostNum != null
      ? convertQuantity(packQtyNum, packUnitEff || unitAbbr, unitAbbr || packUnitEff) ?? packQtyNum
      : null;
  const suggestedFromMargin =
    costNum != null && costNum > 0 && marginNum != null && marginNum > 0 && marginNum < 100
      ? costNum / (1 - marginNum / 100)
      : null;
  // Ticket-tier capacity gating: the sum of tier capacities must never exceed the event total.
  const totalCapNum = totalCapacity !== '' ? parseInt(totalCapacity, 10) || 0 : 0;
  const tiersAllocated = tiers.reduce((sum, t) => sum + (t.capacity || 0), 0);
  const tiersOverCapacity = isService && totalCapNum > 0 && tiersAllocated > totalCapNum;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-50 w-full max-w-3xl mx-4 max-h-[92vh] overflow-y-auto">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">{lockToEvent ? (item ? 'Edit Event' : 'New Event') : (item ? `Edit ${itemNoun}` : `New ${itemNoun}`)}</h2>
              <button onClick={onClose} className="p-1 rounded-lg hover:bg-accent transition-colors">
                <X className="h-5 w-5 text-muted-foreground" />
              </button>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Identity */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Name *</label>
                  <Input placeholder="Item name" value={name} onChange={(e) => setName(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">SKU</label>
                  <Input
                    placeholder="Auto-generated if blank"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className={skuTaken ? 'border-red-400 focus-visible:ring-red-400' : undefined}
                    aria-invalid={skuTaken}
                  />
                  {skuTaken && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      This SKU is already used by another item — choose a different one.
                    </p>
                  )}
                </div>
              </div>

              {dupMatches.length > 0 && (
                <DuplicateNameWarning
                  matches={dupMatches}
                  entityLabel={itemNoun.toLowerCase()}
                  renderDetail={(i) => i.sku}
                  onUseExisting={onSelectExisting ? (i) => onSelectExisting(i) : undefined}
                />
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Type *</label>
                  <select value={type} onChange={(e) => setType(e.target.value)} disabled={lockToEvent} className={`${selectCls} ${lockToEvent ? 'opacity-60 cursor-not-allowed' : ''}`}>
                    {typeOptions.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Barcode</label>
                  <div className="flex items-center gap-2">
                    <Input className="flex-1" placeholder="Barcode (optional)" value={barcode} onChange={(e) => setBarcode(e.target.value)} />
                    <BarcodeScanButton
                      title="Scan barcode"
                      hint="Point the camera at the product barcode."
                      onScan={(code) => setBarcode(code)}
                    />
                  </div>
                  {scope.showBarcodeType && (
                    <select value={barcodeType} onChange={(e) => setBarcodeType(e.target.value)} className={`${selectCls} mt-2`}>
                      <option value="">Barcode type (auto)</option>
                      <option value="EAN13">EAN-13</option>
                      <option value="UPC">UPC</option>
                      <option value="CODE128">CODE128</option>
                      <option value="QR">QR</option>
                    </select>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Category</label>
                  <CreatableSelect
                    value={categoryId}
                    onChange={setCategoryId}
                    options={(visibleCategories ?? []).map((c) => ({ id: c.id, name: c.name }))}
                    placeholder="No category"
                    disabled={lockToEvent}
                    onAddClick={lockToEvent ? undefined : () => setAddCategoryOpen(true)}
                    addLabel="Add category"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Unit</label>
                  <CreatableSelect
                    value={unitId}
                    onChange={setUnitId}
                    options={(units ?? []).map((u) => ({ id: u.id, name: u.name, hint: u.abbreviation || undefined }))}
                    placeholder="No unit"
                    disabled={lockToEvent}
                    onAddClick={lockToEvent ? undefined : () => setAddUnitOpen(true)}
                    addLabel="Add unit"
                  />
                  {unitChange && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100 space-y-2">
                      {unitChange.factor != null ? (
                        <p>
                          Changing the stock unit from <b>{unitChange.from}</b> to <b>{unitChange.to}</b>: stock on hand,
                          reorder levels, cost per unit and prices convert automatically
                          (1 {unitChange.from} = {formatFactor(unitChange.factor)} {unitChange.to}; a cost of 450 per 1000 {unitChange.from} stays
                          450 per {formatFactor(1000 * unitChange.factor)} {unitChange.to}).
                        </p>
                      ) : (
                        <>
                          <p>
                            <b>{unitChange.from}</b> and <b>{unitChange.to}</b> don’t convert automatically. Say how many {unitChange.from} make
                            one {unitChange.to} so stock, costs and prices carry over (needed when the item has stock).
                          </p>
                          <div className="flex items-center gap-2">
                            <span>1 {unitChange.to} =</span>
                            <Input
                              type="number"
                              step={DECIMAL_STEP}
                              min="0"
                              value={rescaleOldPerNew}
                              onChange={(e) => setRescaleOldPerNew(e.target.value)}
                              className="h-8 w-28"
                              aria-label={`How many ${unitChange.from} make one ${unitChange.to}`}
                            />
                            <span>{unitChange.from}</span>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Brand / Model / Manufacturer — GOODS only (retail electronics, appliances, hardware).
                  Brand is the tenant ItemBrand master (searchable + creatable); model names the exact
                  product variant (e.g. "HP 840 8/256") that serial units + warranties register against.
                  Hidden for SERVICE/RECIPE/INGREDIENT/VOUCHER/EQUIPMENT — matches the form's other
                  type-conditional sections. */}
              {type === 'GOODS' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Brand <span className="text-muted-foreground font-normal">(optional)</span></label>
                    <BrandCombobox orgSlug={orgSlug} value={brandId} onChange={setBrandId} onAddClick={() => setAddBrandOpen(true)} />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium inline-flex items-center gap-1">
                      Model <span className="text-muted-foreground font-normal">(optional)</span>
                      <InfoHint title="Model identifies the exact product">
                        The specific product/variant — e.g. &ldquo;HP 840 8/256&rdquo;. Units of the same
                        model share brand, name and specs but each carry their own serial number, so serial
                        units and warranties are registered against this product.
                      </InfoHint>
                    </label>
                    {/* Searchable + creatable combobox over models already used on the tenant's goods,
                        narrowed to the selected brand (a model belongs to a brand). No Model master —
                        model stays per-item free text, so "+ New model" simply selects the typed string. */}
                    <ModelCombobox orgSlug={orgSlug} value={model} onChange={setModel} brandId={brandId || undefined} onAddClick={() => setAddModelOpen(true)} />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <label className="text-sm font-medium">Manufacturer <span className="text-muted-foreground font-normal">(optional)</span></label>
                    <Input placeholder="e.g. HP Inc." value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} />
                  </div>
                </div>
              )}

              {/* Preferred Supplier — procurement attribute (drives per-vendor PO split). Shown
                  for stockable items; searchable combobox with an inline "+ Add new vendor". */}
              {isStockable && (
                <div className="space-y-2">
                  <label className="text-sm font-medium">Preferred Supplier <span className="text-muted-foreground font-normal">(optional)</span></label>
                  <CreatableSelect
                    value={preferredSupplierId}
                    valueLabel={preferredSupplierName}
                    onChange={(id) => {
                      setPreferredSupplierId(id);
                      if (!id) setPreferredSupplierName('');
                    }}
                    options={(preferredSuppliersPage?.data ?? []).map(supplierOption)}
                    placeholder="Select a preferred supplier..."
                    onRemoteSearch={searchPreferredSuppliers}
                    onAddClick={() => setAddVendorOpen(true)}
                    addLabel="Add new vendor"
                  />
                  <p className="text-xs text-muted-foreground">Default vendor used when auto-cutting purchase orders for this item.</p>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-sm font-medium">Description</label>
                <textarea
                  placeholder="Optional description..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  className="w-full rounded-lg border border-input bg-transparent px-4 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none resize-none"
                />
              </div>

              {/* Images — multi-image gallery (edit mode) with single-image fallback (create mode).
                  The primary image is mirrored to image_url for backward compatibility. */}
              <ItemImagesManager
                orgSlug={orgSlug}
                itemId={item?.id}
                primaryUrl={imageUrl}
                onPrimaryChange={setImageUrl}
              />

              {/* Not for sale — hidden from EVERY sales surface (POS, ordering) while still
                  stocked/purchased/counted. For raw ingredients bought pre-portioned,
                  cleaning supplies, internal consumables. Distinct from non-billable
                  (which still reaches the till at KES 0). Placed BEFORE the Cost/Selling-price
                  sections below since it gates whether those become mandatory. */}
              <label className="flex items-start gap-2 text-sm cursor-pointer rounded-lg border border-border p-3" title="Excluded from all sales interfaces (POS, ordering) — the item stays fully stockable and purchasable.">
                <input type="checkbox" checked={notForSale} onChange={(e) => setNotForSale(e.target.checked)} className="rounded mt-0.5" />
                <span>
                  Not for sale
                  <br />
                  <span className="text-xs text-muted-foreground font-normal">
                    Never appears on any sales interface (POS, ordering). For ingredients, cleaning supplies and internal consumables that are still stocked, purchased and counted. Cost and Selling Price below are optional when this is checked.
                  </span>
                </span>
              </label>

              {/* Internal cost for SERVICE / VOUCHER items: what it costs the business to deliver
                  the service (labour, transport, materials) or to back the voucher. Not
                  pack-based and not stocked; it is the invoice line's cost snapshot for margin
                  and COGS, while the Selling Price below is what the customer is charged. */}
              {(type === 'SERVICE' || type === 'VOUCHER') && !isEventMode && (
                <div className="space-y-2">
                  <label className="text-sm font-medium inline-flex items-center gap-1">Internal cost (KES) <span className="text-muted-foreground font-normal">(optional)</span>
                    <InfoHint title="What this costs you to deliver">
                      The business&apos;s own cost of providing one unit of this {type === 'VOUCHER' ? 'voucher' : 'service'}.
                      Never shown to customers; used for margins and cost of sales. The customer is charged the Selling Price below.
                    </InfoHint>
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step={DECIMAL_STEP}
                    placeholder="e.g. 1500"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="sm:max-w-xs"
                  />
                </div>
              )}

              {/* Cost — pack-aware: price paid per pack/amount, e.g. 52.50 per 500 ml */}
              {['GOODS', 'INGREDIENT', 'EQUIPMENT'].includes(type) && (
                <div className="space-y-2">
                  <label className="text-sm font-medium inline-flex items-center gap-1">Cost (KES)
                    <InfoHint title="Enter cost the way you buy it">
                      The price you pay and the amount it buys — e.g. a 500&nbsp;ml milk packet at KES&nbsp;52.50 is
                      &ldquo;52.50 per 500 ml&rdquo;. The system derives the cost per base unit
                      {unitAbbr ? <> ({unitAbbr})</> : null} for recipe costing and margins, so pack prices are never
                      mistaken for per-unit costs.
                    </InfoHint>
                  </label>
                  {/* Responsive: price takes the row on mobile, the "per qty unit" basis wraps
                      below; side-by-side from sm up. The unit is NOT asked twice — when the
                      item's Unit is selected above it renders as a static suffix, and the
                      picker only shows while no unit is chosen (picking one back-fills Unit). */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <Input
                      type="number"
                      min="0"
                      step={DECIMAL_STEP}
                      placeholder="Price paid"
                      value={costPrice}
                      onChange={(e) => setCostPrice(e.target.value)}
                      className="sm:flex-1 sm:min-w-0"
                      required={!notForSale}
                    />
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground shrink-0">per</span>
                      <Input
                        type="number"
                        min="0"
                        step={DECIMAL_STEP}
                        placeholder="1"
                        value={packQty}
                        onChange={(e) => setPackQty(e.target.value)}
                        className="w-24 shrink-0"
                        title={unitAbbr ? `Amount in ${unitAbbr} the price buys (e.g. 500 for a 500 ml packet)` : 'Amount the price buys (e.g. 500 for a 500 ml packet)'}
                      />
                      {unitAbbr ? (
                        <span
                          className="text-sm font-medium text-muted-foreground whitespace-nowrap"
                          title="The item's unit, selected above"
                        >
                          {unitAbbr}
                        </span>
                      ) : (
                        <select
                          value={normalizeUnit(packUnit)}
                          onChange={(e) => {
                            const abbr = e.target.value;
                            setPackUnit(abbr);
                            // No item unit chosen yet — adopt this as the item's unit too so
                            // the user never has to select the same unit in two places.
                            if (abbr && !unitId) {
                              const match = (units ?? []).find((u) => normalizeUnit(u.abbreviation) === abbr);
                              if (match) {
                                setUnitId(match.id);
                                setPackUnit('');
                              }
                            }
                          }}
                          className="w-36 rounded-lg border border-input bg-transparent px-3 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none"
                          title="Unit of the amount the price buys — also sets the item's unit above"
                        >
                          <option value="">unit…</option>
                          {unitOptionsForBase('').map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                  {!packIsUnitCost && costNum != null && packUnitEff && (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      = KES {costNum.toFixed(4).replace(/\.?0+$/, '')} per {packUnitEff} — the figure used for recipe costing and margins.
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">Used for recipe costing and food cost variance reports.</p>
                </div>
              )}

              {/* Pricing: Selling Price (the mandatory default price) + optional Retail/Wholesale
                  tier overrides. Not GOODS/EQUIPMENT-only — ingredients and services are sellable
                  too (e.g. selling excess raw stock, a standalone salon/professional service with
                  no ticket tiers), so this must not be hidden for those types. RECIPE keeps its
                  own dedicated Selling Price field in the BOM section below (tied to food-cost /
                  batch economics) rather than duplicating it here. Retail/Wholesale default to
                  Selling Price on submit when left blank — see handleSubmit. */}
              {['GOODS', 'EQUIPMENT', 'INGREDIENT', 'SERVICE', 'VOUCHER'].includes(type) && (
                <div className="space-y-3 border border-border rounded-lg p-3">
                  <p className="text-sm font-semibold">Pricing</p>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Selling Price (KES)</label>
                    <Input
                      type="number"
                      min="0"
                      step={DECIMAL_STEP}
                      placeholder="e.g. 2500"
                      value={sellingPrice}
                      onChange={(e) => setSellingPrice(e.target.value)}
                      required={!notForSale}
                      className="sm:max-w-xs"
                    />
                    <p className="text-xs text-muted-foreground">The default price customers pay. Used at POS whenever no Retail price is set below.</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Wholesale / Min Price (KES) <span className="text-muted-foreground font-normal">(optional)</span></label>
                      <Input type="number" min="0" step={DECIMAL_STEP} placeholder="Wholesale" value={minSellingPrice} onChange={(e) => setMinSellingPrice(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Retail / Max Price (KES) <span className="text-muted-foreground font-normal">(optional)</span></label>
                      <Input type="number" min="0" step={DECIMAL_STEP} placeholder="Retail" value={maxSellingPrice} onChange={(e) => setMaxSellingPrice(e.target.value)} />
                    </div>
                    {/* Margin is cost-derived — only meaningful where a Cost input exists:
                        stockables' pack cost, or SERVICE/VOUCHER internal cost. */}
                    {(isStockable || ((type === 'SERVICE' || type === 'VOUCHER') && !isEventMode)) && (
                      <div className="space-y-2">
                        <label className="text-sm font-medium">Target Margin (%) <span className="text-muted-foreground font-normal">(optional)</span></label>
                        <Input type="number" min="0" max="99.9" step={DECIMAL_STEP} placeholder="e.g. 30" value={targetMargin} onChange={(e) => setTargetMargin(e.target.value)} />
                      </div>
                    )}
                  </div>
                  {minMaxInvalid && (
                    <p className="text-xs text-destructive">Wholesale price cannot exceed the retail price.</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Left blank, <span className="font-semibold">Retail / Max</span> and <span className="font-semibold">Wholesale / Min</span> both
                    default to the Selling Price above. Set them only to run separate Retail/Wholesale price profiles at POS — the
                    system never substitutes a cost-plus-margin estimate when a selling price is provided.
                  </p>
                  {suggestedFromMargin != null && (
                    <p className="text-xs text-muted-foreground">
                      Guide only — at {targetMargin}% margin a cost-plus price would be ≈ <span className="font-semibold">KES {suggestedFromMargin.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                      {' '}(cost ÷ (1 − margin)). This is a hint; your Retail price above is what actually sells.
                    </p>
                  )}
                </div>
              )}

              {/* Tax & compliance: per-item override of the tenant default. Shown for every item
                  type: eTIMS registers and bands ingredients and equipment too (purchases and
                  stock movements carry the tax band), not only what is sold. */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Tax Code <span className="text-muted-foreground font-normal">(optional)</span></label>
                    <TaxCodeCombobox orgSlug={orgSlug} value={taxCode} onChange={setTaxCode} />
                    <p className="text-xs text-muted-foreground">
                      {item?.tax_code_id
                        ? (item.metadata?.tax_code_source === 'manual'
                          ? 'Set on this item by hand. It stays when VAT is switched on or off; only a new default in Settings replaces it.'
                          : 'Set automatically. Choosing a code here keeps it on this item when VAT is switched on or off.')
                        : 'Leave blank for the automatic code: the default in Settings, else D (Non-VAT), or B (VAT 16%) once the business charges VAT.'}
                    </p>
                  </div>
                  <label className="flex items-start gap-2 text-sm cursor-pointer sm:pt-7">
                    <input type="checkbox" checked={taxInclusive} onChange={(e) => setTaxInclusive(e.target.checked)} className="rounded mt-0.5" />
                    <span>Price is inclusive of tax (VAT)<br /><span className="text-xs text-muted-foreground font-normal">Tax is computed backwards from the price.</span></span>
                  </label>
                  {/* KRA eTIMS classification — inventory is the item source of truth; these
                      drive treasury's eTIMS item registration (saveItem) instead of defaults. */}
                  <div className="space-y-2">
                    <label className="text-sm font-medium">eTIMS Classification <span className="text-muted-foreground font-normal">(optional)</span></label>
                    <EtimsCodeSelect orgSlug={orgSlug} codeType="ITEM_CLS" value={etimsClsCd} onChange={setEtimsClsCd} placeholder={classPlaceholder} />
                    <p className="text-xs text-muted-foreground">
                      KRA UNSPSC item class for eTIMS registration.
                      {item?.etims_item_cls_effective
                        ? ` Registers with ${item.etims_item_cls_effective} (${item.etims_item_cls_source === 'category' ? 'from its category' : 'set on this item'}).`
                        : ''}
                    </p>
                  </div>
                  {/* A service has no package, so KRA's package unit is not asked for it. */}
                  <div className={`grid gap-3 ${type === 'SERVICE' ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {type !== 'SERVICE' && (
                      <div className="space-y-2">
                        <label className="text-sm font-medium">eTIMS Package Unit</label>
                        <EtimsCodeSelect orgSlug={orgSlug} codeType="PKG_UNIT" value={etimsPkgUnit} onChange={setEtimsPkgUnit} placeholder="Default: NT" />
                      </div>
                    )}
                    <div className="space-y-2">
                      <label className="text-sm font-medium">eTIMS Quantity Unit</label>
                      <EtimsCodeSelect orgSlug={orgSlug} codeType="QTY_UNIT" value={etimsQtyUnit} onChange={setEtimsQtyUnit} placeholder="Default: unit's KRA mapping" />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    eTIMS registers this item at KRA as item type {kraType.code} ({kraType.label}).
                  </p>
                </div>

              {/* Non-billable — applies to anything the POS can ring up or deduct: stockable
                  goods/ingredients/equipment AND recipes (free accompaniments like ugali or
                  greens are RECIPE items). Lives OUTSIDE the stockable-only section so recipe
                  accompaniments can be flagged too. POS forces the price to 0 at the till. */}
              {(isStockable || isRecipe) && (
                <label className="flex items-start gap-2 text-sm cursor-pointer rounded-lg border border-border p-3" title="Never charged at the POS even if a selling price exists (free accompaniments, supplies like tissue/packaging). Stock still deducts on sale.">
                  <input type="checkbox" checked={nonBillable} onChange={(e) => setNonBillable(e.target.checked)} className="rounded mt-0.5" />
                  <span>
                    Non-billable (never charged at POS)
                    <br />
                    <span className="text-xs text-muted-foreground font-normal">
                      Free accompaniments (ugali, greens) and supplies (tissue, packaging) reach the till at KES 0 — stock still deducts on sale.
                    </span>
                  </span>
                </label>
              )}

              {/* Reusable menu component — RECIPE items that other recipes may consume
                  (Black Tea 30 ml inside an Iced Passion Tea). The content-per-portion
                  declaration lets ml/g lines cost + deduct fractions of one portion. */}
              {isRecipe && (
                <div className="space-y-3 rounded-lg border border-border p-3">
                  <label className="flex items-start gap-2 text-sm cursor-pointer">
                    <input type="checkbox" checked={usableInRecipes} onChange={(e) => setUsableInRecipes(e.target.checked)} className="rounded mt-0.5" />
                    <span>
                      Usable as an ingredient in other recipes
                      <br />
                      <span className="text-xs text-muted-foreground font-normal">
                        Makes this item pickable in the recipe builder (e.g. Black Tea poured into an Iced Passion Tea).
                        Selling it inside another recipe consumes this recipe&apos;s own ingredients automatically.
                      </span>
                    </span>
                  </label>
                  {usableInRecipes && (
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium inline-flex items-center gap-1">
                        Content per portion
                        <InfoHint title="Content per portion">
                          How much ONE portion of this recipe contains — e.g. a pot of tea holds 300&nbsp;ml.
                          Other recipes can then use ml/g lines (30&nbsp;ml of Black Tea = 0.1 portion) and
                          costing/stock deduction stay exact. Leave blank if other recipes will reference whole portions.
                        </InfoHint>
                      </label>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min="0"
                          step="any"
                          placeholder="e.g. 300"
                          value={unitContentQty}
                          onChange={(e) => setUnitContentQty(e.target.value)}
                          className="max-w-35"
                        />
                        <select
                          value={unitContentUom}
                          onChange={(e) => setUnitContentUom(e.target.value)}
                          className="h-9 rounded-lg border border-input bg-transparent px-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none"
                          disabled={unitContentQty === ''}
                        >
                          <option value="ml">ml</option>
                          <option value="l">L</option>
                          <option value="g">g</option>
                          <option value="kg">kg</option>
                        </select>
                        <span className="text-xs text-muted-foreground">per portion</span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Stock-only fields — irrelevant for services/events/vouchers/recipes */}
              {isStockable && (
                <>
                  <BreakBulkSection
                    orgSlug={orgSlug}
                    itemId={item?.id}
                    value={breakBulk}
                    onChange={setBreakBulk}
                    unitLabel={selectedUnit?.name?.toLowerCase()}
                  />
                  {/* Opening stock — create mode only. Edits go through Adjustments / Stock Take. */}
                  {!item ? (
                    <div className="space-y-2 rounded-lg border border-border bg-accent/20 p-3">
                      <label className="text-sm font-medium inline-flex items-center gap-1">
                        Initial Stock on Hand{unitAbbr ? <span className="text-muted-foreground font-normal"> (in {unitAbbr})</span> : <span className="text-muted-foreground font-normal"> (optional)</span>}
                        <InfoHint title="Opening balance — enter it in the base unit">
                          {unitIsWholeOnly ? (
                            <>
                              Enter how many whole {unitAbbr || 'units'} you have right now — {selectedUnit?.name?.toLowerCase() ?? 'this unit'} is
                              a count-based unit, so fractions (e.g. 4427.67) aren&apos;t allowed. It seeds on-hand in your
                              default warehouse as an <em>opening balance</em> adjustment; change it afterwards only via{' '}
                              <strong>Adjustments</strong> or a <strong>Stock Take</strong>.
                            </>
                          ) : (
                            <>
                              Enter how much you have right now measured in this item&apos;s <strong>base unit</strong>
                              {unitAbbr ? <> ({unitAbbr})</> : null}, not in packs. Decimals are allowed. Example: two 3&nbsp;L
                              bottles of oil with one half-used = 3 + 1.5 = <strong>4.5</strong> (base unit&nbsp;L). If you&apos;d
                              rather count whole bottles, set the item&apos;s unit to &ldquo;bottle&rdquo; instead and enter the
                              bottle count. It seeds on-hand in your default warehouse as an <em>opening balance</em> adjustment;
                              change it afterwards only via <strong>Adjustments</strong> or a <strong>Stock Take</strong>.
                            </>
                          )}
                        </InfoHint>
                      </label>
                      <div className="relative">
                        <Input
                          type="number"
                          min="0"
                          step={unitIsWholeOnly ? '1' : DECIMAL_STEP}
                          placeholder="0"
                          value={initialQty}
                          onChange={(e) => setInitialQty(e.target.value)}
                          className={unitAbbr ? 'pr-14' : undefined}
                        />
                        {unitAbbr && (
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">{unitAbbr}</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {unitIsWholeOnly
                          ? `Whole ${unitAbbr || 'unit'} count, added to the default warehouse. This unit doesn't allow fractional quantities.`
                          : <>Amount in the item&apos;s base unit{unitAbbr ? <> ({unitAbbr})</> : null}, added to the default warehouse.
                             Convert packs to the base unit first (e.g. 2 × 3&nbsp;L = 6&nbsp;L). Decimals allowed.</>}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground -mt-1">
                      To change stock levels, use <strong>Stock&nbsp;›&nbsp;Adjustments</strong> or a <strong>Stock Take</strong> — opening stock is set once, at creation.
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-medium inline-flex items-center gap-1">
                        Reorder Level{unitAbbr ? <span className="text-muted-foreground font-normal"> ({unitAbbr})</span> : null}
                        <InfoHint title="Reorder point">When on-hand falls to or below this number{unitAbbr ? <> of {unitAbbr}</> : null}, the item flags as low stock (and can auto-raise a purchase order). This is a threshold, not a stock quantity.</InfoHint>
                      </label>
                      <div className="relative">
                        <Input type="number" min="0" placeholder="0" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} className={unitAbbr ? 'pr-14' : undefined} />
                        {unitAbbr && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">{unitAbbr}</span>}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium inline-flex items-center gap-1">
                        Reorder Quantity{unitAbbr ? <span className="text-muted-foreground font-normal"> ({unitAbbr})</span> : null}
                        <InfoHint title="Reorder quantity">How much to reorder when the level is hit — the default order/top-up amount{unitAbbr ? <> in {unitAbbr}</> : null}. Not your current stock.</InfoHint>
                      </label>
                      <div className="relative">
                        <Input type="number" min="0" placeholder="0" value={reorderQty} onChange={(e) => setReorderQty(e.target.value)} className={unitAbbr ? 'pr-14' : undefined} />
                        {unitAbbr && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">{unitAbbr}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input type="checkbox" checked={requiresAge} onChange={(e) => setRequiresAge(e.target.checked)} className="rounded" />
                      Requires Age Verification
                    </label>
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input type="checkbox" checked={isPerishable} onChange={(e) => setIsPerishable(e.target.checked)} className="rounded" />
                      Perishable
                    </label>
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input type="checkbox" checked={trackLots} onChange={(e) => setTrackLots(e.target.checked)} className="rounded" />
                      Track Lots / Batches
                    </label>
                    {scope.showControlledSubstance && (
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <input type="checkbox" checked={isControlledSubstance} onChange={(e) => setIsControlledSubstance(e.target.checked)} className="rounded" />
                        Controlled Substance
                      </label>
                    )}
                    {scope.showSerialTracking && (
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <input type="checkbox" checked={trackSerial} onChange={(e) => setTrackSerial(e.target.checked)} className="rounded" />
                        <span className="inline-flex items-center gap-1">
                          Track Serial Numbers
                          <InfoHint title="One product, many serial numbers">
                            Turn this on when every unit of this product is individually identified — e.g. a
                            &ldquo;HP 840 8/256&rdquo; laptop. You keep <strong>one item</strong> here (the model), and
                            each physical unit is a separate <strong>serial</strong>: serials are captured per unit at
                            goods receipt, on-hand equals the count of available serials, and the exact serial sold is
                            marked sold at POS — which is what a warranty is later verified against.
                          </InfoHint>
                        </span>
                      </label>
                    )}
                  </div>

                  {/* Content per unit — bridges count-stocked packaged goods (a 750 ml whiskey
                      bottle stocked in pieces) to ml/g recipe lines: a 30 ml tot deducts
                      30/750 = 0.04 pieces, so 25 tots deplete exactly one bottle. */}
                  <div className="space-y-2">
                    <label className="text-sm font-medium inline-flex items-center gap-1">
                      Content per unit <span className="text-muted-foreground font-normal">(optional)</span>
                      <InfoHint title="Content per unit">
                        How much ONE stock unit contains — e.g. a whiskey bottle stocked in pieces holds 750&nbsp;ml.
                        Recipe lines in ml/g (tots, pours) then cost and deduct fractional units automatically:
                        25 × 30&nbsp;ml tots deplete exactly one 750&nbsp;ml bottle.
                      </InfoHint>
                    </label>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="e.g. 750"
                        value={unitContentQty}
                        onChange={(e) => setUnitContentQty(e.target.value)}
                        className="max-w-35"
                      />
                      <select
                        value={unitContentUom}
                        onChange={(e) => setUnitContentUom(e.target.value)}
                        className="h-9 rounded-lg border border-input bg-transparent px-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none"
                        disabled={unitContentQty === ''}
                      >
                        <option value="ml">ml</option>
                        <option value="l">L</option>
                        <option value="g">g</option>
                        <option value="kg">kg</option>
                      </select>
                      <span className="text-xs text-muted-foreground">per {unitAbbr || 'unit'}</span>
                    </div>
                  </div>

                  {/* Shelf life — only meaningful for perishable / lot-tracked goods. Per-batch
                      expiry dates are entered at goods receipt (Lots); this seeds them. */}
                  {scope.showShelfLife && (isPerishable || trackLots) && (
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Default Shelf Life (days)</label>
                      <Input type="number" min="0" placeholder="e.g. 365" value={shelfLifeDays} onChange={(e) => setShelfLifeDays(e.target.value)} />
                      <p className="text-xs text-muted-foreground">Used to auto-fill a batch&apos;s expiry date at goods receipt when none is entered. Exact expiry is set per lot on the Lots &amp; Batches page.</p>
                    </div>
                  )}

                  {scope.showWeightDimensions && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-sm font-medium">Weight (kg)</label>
                        <Input type="number" min="0" step={DECIMAL_STEP} placeholder="Unit weight for shipping/logistics" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-medium">Dimensions (cm) — L × W × H</label>
                        <div className="grid grid-cols-3 gap-2">
                          <Input type="number" min="0" step={DECIMAL_STEP} placeholder="L" value={dimLength} onChange={(e) => setDimLength(e.target.value)} />
                          <Input type="number" min="0" step={DECIMAL_STEP} placeholder="W" value={dimWidth} onChange={(e) => setDimWidth(e.target.value)} />
                          <Input type="number" min="0" step={DECIMAL_STEP} placeholder="H" value={dimHeight} onChange={(e) => setDimHeight(e.target.value)} />
                        </div>
                        <p className="text-xs text-muted-foreground">Used for shipping/packing and shelf planning.</p>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Stock tracking mode — AccuPOS/Square-style per-item depletion control. */}
              {(isStockable || isRecipe) && (
                <div className="space-y-2">
                  <label className="text-sm font-medium inline-flex items-center gap-1">
                    Stock Tracking
                    <InfoHint title="Stock tracking mode">
                      <strong>Default</strong>: recipe items follow the tenant policy in Settings; goods/ingredients always deplete.{' '}
                      <strong>Always deplete</strong>: selling this item always reduces stock (recipes deplete their ingredients).{' '}
                      <strong>Non-depleting</strong>: sells without touching stock and is never auto-marked sold-out — for businesses
                      that count stock manually. Usage can still be recorded for variance reports.
                    </InfoHint>
                  </label>
                  <select
                    value={stockTrackingMode}
                    onChange={(e) => setStockTrackingMode(e.target.value as 'default' | 'tracked' | 'non_depleting')}
                    className="h-9 w-full max-w-xs rounded-lg border border-input bg-transparent px-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none"
                  >
                    <option value="default">Default (follow tenant policy)</option>
                    <option value="tracked">Always deplete stock</option>
                    <option value="non_depleting">Non-depleting (manual counting)</option>
                  </select>
                </div>
              )}

              {/* Service duration — services (salon/barber) appointment length */}
              {isService && !isEventMode && scope.showServiceDuration && (
                <div className="space-y-2">
                  <label className="text-sm font-medium">Service Duration (minutes)</label>
                  <Input type="number" min="0" placeholder="e.g. 45" value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} />
                  <p className="text-xs text-muted-foreground">Used for appointment scheduling at POS.</p>
                </div>
              )}

              {/* Recipe section — RECIPE type only */}
              {isRecipe && (
                <div className="space-y-3 border-t border-border pt-4">
                  <button
                    type="button"
                    onClick={() => setRecipeOpen((o) => !o)}
                    className="flex items-center justify-between w-full text-sm font-semibold"
                  >
                    <span className="inline-flex items-center gap-1">Recipe / BOM Ingredients
                      <InfoHint title="Recipe defines consumption, not stock">
                        These ingredients are what one batch of this item <em>uses up</em> when sold or produced — they are
                        not this item&apos;s own stock (a recipe/menu item holds no stock of its own). New ingredients are
                        auto-created empty; set each ingredient&apos;s opening stock on its own item, via Adjustments, or a
                        Stock Take.
                      </InfoHint>
                    </span>
                    {recipeOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>

                  {recipeOpen && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Selling Price (KES) *</label>
                          <Input
                            type="number"
                            min={0}
                            step={DECIMAL_STEP}
                            placeholder="e.g. 900"
                            value={sellingPrice}
                            onChange={(e) => setSellingPrice(e.target.value)}
                          />
                          <p className="text-xs text-muted-foreground">The price customers pay. Never overwritten by the system.</p>
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Servings (yield)</label>
                          <Input
                            type="number"
                            min={0.1}
                            step={DECIMAL_STEP}
                            placeholder="1"
                            value={servings}
                            onChange={(e) => setServings(e.target.value)}
                          />
                          <p className="text-xs text-muted-foreground">Portions this batch produces.</p>
                        </div>
                      </div>

                      {/* Ingredient rows */}
                      <div className="space-y-0">
                        <div className={`hidden md:grid ${RECIPE_GRID_HEADER} gap-2 py-1 text-xs font-medium text-muted-foreground border-b border-border`}>
                          <span>Ingredient</span><span>Qty</span><span>Unit</span><span>Waste%</span><span>EP Cost</span><span>Line</span><span/>
                        </div>
                        {recipeIngredients.map((row, i) => (
                          <RecipeIngredientRow
                            key={i}
                            orgSlug={orgSlug}
                            row={row}
                            index={i}
                            units={units}
                            onChange={(idx, updated) =>
                              setRecipeIngredients((prev) => prev.map((r, j) => j === idx ? updated : r))
                            }
                            onRemove={(idx) =>
                              setRecipeIngredients((prev) => prev.filter((_, j) => j !== idx))
                            }
                          />
                        ))}
                        <button
                          type="button"
                          onClick={() => setRecipeIngredients((prev) => [...prev, {
                            ingredient_name: '', ingredient_sku: '', qty: 0, unit: 'g', waste_percent: 0, notes: '',
                          }])}
                          className="flex items-center gap-1 text-xs text-primary hover:underline mt-2"
                        >
                          <Plus className="h-3 w-3" /> Add Ingredient
                        </button>
                      </div>

                      {/* Live budget bar */}
                      {sellingPrice && parseFloat(sellingPrice) > 0 && (
                        <FoodCostBudgetBar
                          sellingPrice={parseFloat(sellingPrice)}
                          batchCost={batchCost}
                          servings={parseFloat(servings) || 1}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Hospitality — non-event SERVICE items in hospitality/services outlets only
                  (rooms / facilities / amenities / salon services). Hidden for retail, pharmacy,
                  manufacturing etc. where SERVICE items carry no hospitality semantics. */}
              {isService && !isEventMode && scope.showHospitality && (
                <div className="space-y-4 border-t border-border pt-4">
                  <p className="text-sm font-semibold">Service Details</p>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Service type</label>
                    <select
                      value={serviceTypeOptions.some((o) => o.value === useCase) ? useCase : 'PROFESSIONAL_SERVICE'}
                      onChange={(e) => setUseCase(e.target.value as ItemUseCase)}
                      className={selectCls}
                    >
                      {serviceTypeOptions.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                    </select>
                    <p className="text-xs text-muted-foreground">
                      Drives how this service is sold &amp; priced in POS. A services outlet only shows the services of its own type
                      (plus Professional Service ones). Rates are set under Pricing tiers.
                    </p>
                  </div>

                  {useCase === 'HOSPITALITY_ROOM' && (
                    <>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Meal Plan</label>
                          <select value={mealPlan} onChange={(e) => setMealPlan(e.target.value)} className={selectCls}>
                            <option value="">— Select —</option>
                            {MEAL_PLANS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Occupancy Basis</label>
                          <select value={occupancyBasis} onChange={(e) => setOccupancyBasis(e.target.value)} className={selectCls}>
                            <option value="">— Select —</option>
                            <option value="per_room">Per Room</option>
                            <option value="per_person_sharing">Per Person Sharing</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-4">
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Max Adults</label>
                          <Input type="number" min="0" placeholder="2" value={maxAdults} onChange={(e) => setMaxAdults(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Max Children</label>
                          <Input type="number" min="0" placeholder="0" value={maxChildren} onChange={(e) => setMaxChildren(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-medium">Single Supplement (KES)</label>
                          <Input type="number" min="0" step={DECIMAL_STEP} placeholder="0" value={singleSupplement} onChange={(e) => setSingleSupplement(e.target.value)} />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <input type="checkbox" checked={extraBedAllowed} onChange={(e) => setExtraBedAllowed(e.target.checked)} className="rounded" />
                        Extra bed allowed
                      </label>
                    </>
                  )}
                </div>
              )}

              {/* Event Details — event-mode SERVICE items only */}
              {isService && isEventMode && (
                <div className="space-y-4 border-t border-border pt-4">
                  <p className="text-sm font-semibold">Event Details</p>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Start Date &amp; Time</label>
                      <input
                        type="datetime-local"
                        value={eventStartAt}
                        onChange={(e) => setEventStartAt(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium">End Date &amp; Time</label>
                      <input
                        type="datetime-local"
                        value={eventEndAt}
                        onChange={(e) => setEventEndAt(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Venue / Location</label>
                      <Input placeholder="e.g. Urban Loft Busia" value={eventVenue} onChange={(e) => setEventVenue(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Total Capacity (tickets)</label>
                      <Input type="number" min="0" placeholder="e.g. 100" value={totalCapacity} onChange={(e) => setTotalCapacity(e.target.value)} />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <RecurrenceEditor value={recurrenceConfig} onChange={setRecurrenceConfig} />
                  </div>

                  {/* Ticket tiers */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium">Ticket Tiers</label>
                      <button type="button" onClick={addTier} className="flex items-center gap-1 text-xs text-primary hover:underline">
                        <Plus className="h-3 w-3" /> Add Tier
                      </button>
                    </div>
                    {tiers.length === 0 && (
                      <p className="text-xs text-muted-foreground">No tiers — single-price event. Add tiers for General / VIP / VVIP pricing.</p>
                    )}
                    {tiers.map((tier, i) => (
                      <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
                        <div className="space-y-1">
                          {i === 0 && <label className="text-xs text-muted-foreground">Name</label>}
                          <Input placeholder="e.g. VIP" value={tier.name} onChange={(e) => updateTier(i, 'name', e.target.value)} />
                        </div>
                        <div className="space-y-1">
                          {i === 0 && <label className="text-xs text-muted-foreground">Price (KES)</label>}
                          <Input type="number" min="0" step={DECIMAL_STEP} placeholder="0" value={tier.price || ''} onChange={(e) => updateTier(i, 'price', roundDecimal(parseFloat(e.target.value) || 0))} />
                        </div>
                        <div className="space-y-1">
                          {i === 0 && <label className="text-xs text-muted-foreground">Capacity</label>}
                          <Input type="number" min="0" max={totalCapNum || undefined} placeholder="0" value={tier.capacity || ''} onChange={(e) => updateTier(i, 'capacity', parseInt(e.target.value, 10) || 0)} />
                        </div>
                        <button type="button" onClick={() => removeTier(i)} className="pb-0.5 text-destructive hover:opacity-70">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    {tiers.length > 0 && totalCapNum > 0 && (
                      <p className={`text-xs ${tiersOverCapacity ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                        Allocated {tiersAllocated} of {totalCapNum} tickets
                        {tiersOverCapacity
                          ? ` — ${tiersAllocated - totalCapNum} over the event capacity`
                          : ` · ${totalCapNum - tiersAllocated} unallocated`}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* E-commerce / Marketplace — additive online-store attributes. Hidden for events
                  (irrelevant) and recipes (saved via the composite menu-item endpoint, which
                  doesn't accept these fields). Collapsed by default so it never clutters. */}
              {!isEventMode && !isRecipe && (
                <ItemEcommerceFields value={ecommerce} onChange={setEcommerce} />
              )}

              <div className="flex gap-3 pt-2">
                <Button type="button" variant="outline" className="flex-1" onClick={onClose}>Cancel</Button>
                <Button type="submit" className="flex-1" disabled={isPending || tiersOverCapacity || minMaxInvalid || skuTaken || skuCheckLoading}>
                  {isPending ? 'Saving...' : item ? 'Update' : 'Create'}
                </Button>
              </div>
            </form>

            {/* Sizes and colours: outside the form above because it saves on its own (one PUT for
                the whole matrix). Goods only, and only where CatalogScope.showVariants allows it;
                a variant child always shows which product it belongs to. */}
            {item?.variant_of ? (
              <div className="mt-4"><VariantOfNotice orgSlug={orgSlug} item={item} /></div>
            ) : scope.showVariants && type === 'GOODS' && !isEventMode ? (
              <div className="mt-4"><ItemVariantsSection orgSlug={orgSlug} item={item} /></div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {addCategoryOpen && (
        <AddCategoryDialog
          orgSlug={orgSlug}
          initialName=""
          categories={categories ?? []}
          onClose={() => setAddCategoryOpen(false)}
          onCreated={(cat) => { setCategoryId(cat.id); setAddCategoryOpen(false); }}
        />
      )}
      {addUnitOpen && (
        <UnitQuickCreateDialog
          orgSlug={orgSlug}
          onClose={() => setAddUnitOpen(false)}
          onCreated={(u) => { setUnitId(u.id); setAddUnitOpen(false); }}
        />
      )}
      {addBrandOpen && (
        <AddBrandDialog
          orgSlug={orgSlug}
          initialName=""
          brands={brands ?? []}
          onClose={() => setAddBrandOpen(false)}
          onCreated={(brand) => { setBrandId(brand.id); setAddBrandOpen(false); }}
        />
      )}
      {addModelOpen && (
        <AddModelDialog
          initialName=""
          models={models ?? []}
          onClose={() => setAddModelOpen(false)}
          onCreated={(name) => { setModel(name); setAddModelOpen(false); }}
        />
      )}

      {/* Inline "+ Add new vendor" — creates a supplier via the inventory-api master, then
          appends + selects it as the item's preferred supplier. Rendered as a sibling overlay
          so the item form stays mounted and NONE of its in-progress state is lost. */}
      {addVendorOpen && (
        <SupplierFormDialog
          editing={null}
          isPending={createSupplierMut.isPending}
          onClose={() => setAddVendorOpen(false)}
          onSubmit={(data: CreateSupplierInput) => {
            createSupplierMut.mutate(data, {
              onSuccess: (created) => {
                setPreferredSupplierId(created.id);
                setPreferredSupplierName(created.name);
                setAddVendorOpen(false);
                toast.success('Vendor added and set as preferred supplier');
              },
              onError: async (e) => toast.error(await apiErrorMessage(e, 'Failed to add vendor')),
            });
          }}
          onSelectExisting={(supplier) => {
            setPreferredSupplierId(supplier.id);
            setPreferredSupplierName(supplier.name);
            setAddVendorOpen(false);
            toast.success('Using existing vendor as preferred supplier');
          }}
        />
      )}
    </div>
  );
}
