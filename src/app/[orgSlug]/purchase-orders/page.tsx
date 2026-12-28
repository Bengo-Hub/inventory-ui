'use client';

import { Badge, Button, Card, CardContent, CardHeader, Input } from '@/components/ui/base';
import type { ItemResult } from '@/components/inventory/ItemSearchInput';
import { CreatableSelect } from '@/components/inventory/CreatableSelect';
import { SupplierFormDialog } from '@/components/inventory/SupplierFormDialog';
import { WarehouseQuickCreateDialog } from '@/components/inventory/WarehouseQuickCreateDialog';
import { ActiveWarehousePicker } from '@/components/inventory/ActiveWarehousePicker';
import { ThreeWayMatchPanel } from '@/components/inventory/ThreeWayMatchPanel';
import { DetailDrawer } from '@/components/inventory/DetailDrawer';
import { DocFormatMenu, type DocFormat } from '@/components/inventory/DocFormatMenu';
import { downloadBlob } from '@/components/inventory/ExportDialogs';
import { DateRangePicker, type DateRange } from '@/components/ui/date-range-picker';
import { DataTable } from '@bengo-hub/shared-ui-lib/data-table';
import { buildPurchaseOrderColumns, STATUS_VARIANT, STATUS_LABEL, effectivePODate, isOverriddenPODate } from './purchase-orders-columns';
import {
    usePurchaseOrders,
    usePurchaseOrder,
    useCreatePurchaseOrder,
    useAmendPurchaseOrder,
    useSendPurchaseOrder,
    useReceivePurchaseOrder,
    useCancelPurchaseOrder,
    useCloseShortPurchaseOrder,
    useHardDeletePurchaseOrder,
} from '@/hooks/usePurchaseOrders';
import type { PurchaseOrder, POStatus, POBudgetCheck, CreatePOInput } from '@/lib/api/purchase-orders';
import { priceGuardFromError, type PriceGuardResponse } from '@/lib/price-guard';
import { PriceGuardDialog } from '@/components/inventory/PriceGuardDialog';
import { useSuppliers, useCreateSupplier, useSupplierSearch } from '@/hooks/useSuppliers';
import { useUnits } from '@/hooks/useUnits';
import { normalizeUnit, costPerBaseUnit, stockToOrderQuantity } from '@/lib/units/convert';
import type { Unit } from '@/lib/api/units';
import { useActiveWarehouse } from '@/hooks/useActiveWarehouse';
import { useApprovalForObject, useSubmitPurchaseOrderForApproval } from '@/hooks/useApprovals';
import { approvalStateLabel } from '@/lib/api/approvals';
import { BarChart3, DollarSign, Minus, Plus, Search, ShieldCheck, X } from 'lucide-react';
import Link from 'next/link';
import { SearchableCombobox } from '@bengo-hub/shared-ui-lib/combobox';
import { SearchAddTable, type SearchAddOption } from '@bengo-hub/shared-ui-lib/search-add-table';
import { useDebouncedSearch } from '@bengo-hub/shared-ui-lib/search';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useResetPageOnChange } from '@/hooks/use-reset-page-on-change';
import { takePOPrefill } from '@/lib/po-prefill';
import { toast } from 'sonner';
import { usePermissions, P } from '@/hooks/usePermissions';
import { apiClient } from '@/lib/api/client';
import { apiErrorMessage } from '@/lib/api/error-message';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DECIMAL_STEP, parseDecimal } from '@/lib/utils';
import { PdfPreview, useDocumentPreview } from '@bengo-hub/shared-ui-lib/documents';
import { supplierOption } from '@/lib/supplier-balance';
import { SupplierBalanceNote } from '@/components/inventory/SupplierBalanceNote';
import { POLineTaxFields } from '@/components/inventory/POLineTaxFields';
import { getActiveTimeZone } from '@/lib/user-timezone';

interface POLine {
    itemId: string;
    itemName: string;
    quantity: string;
    unitPrice: string;
    unitId: string;
    // Cost basis retained from the selected item so unitPrice can be RECOMPUTED whenever
    // the line's unit changes — e.g. an item costed at 500/kg must become 0.5 when the
    // line unit is switched to "g", not keep showing 500 against the wrong unit.
    costBasis?: {
        costPrice: number | null;
        purchasePrice: number | null;
        purchasePackSize: number | null;
        purchaseUnit: string | null;
        itemUnitId: string | null;
    };
    // Selling-price adjustment decided at order time — carried through to (and still editable
    // on) the goods receipt when this PO is received; applied only then, never at order time.
    newSellingPrice: string;
    priceScope: 'all_stock' | 'new_stock_only';
    // The item's selling price as of when it was picked — context only ("currently X").
    currentSellingPrice?: number | null;
    // Input VAT: treasury tax code ('' = none) and whether unitPrice already holds the VAT.
    taxCode: string;
    priceIncludesTax: boolean;
}

// Default the line's unit to the item's purchase_unit (how it's actually bought — e.g. "kg"),
// matched against the tenant's units list by abbreviation/name; falls back to the item's stock
// unit_id (same convention RecipeIngredientRow/adjustments use) when no purchase_unit match exists.
function resolveDefaultUnitId(item: ItemResult, units: Unit[]): string {
    if (item.purchase_unit) {
        const norm = normalizeUnit(item.purchase_unit);
        const match = units.find((u) => normalizeUnit(u.abbreviation) === norm || normalizeUnit(u.name) === norm);
        if (match) return match.id;
    }
    if (item.unit_id && units.some((u) => u.id === item.unit_id)) return item.unit_id;
    return '';
}

// Auto-fill the line's unit price from the item's known cost: prefer purchase_price (the price
// actually paid per purchase_unit — "how it's bought"), falling back to cost_price (the derived
// per-base-unit EP cost) when no purchase price is on file. Mirrors RecipeIngredientRow's
// hasPack preference. The user can still edit the field afterwards — this only seeds it.
function resolveDefaultUnitPrice(item: ItemResult): string {
    if (item.purchase_price != null) return String(item.purchase_price);
    if (item.cost_price != null) return String(item.cost_price);
    return '';
}

/** Today's date as "YYYY-MM-DD", for the Order Date input's default/max bound. */
function todayStr(): string {
    return new Date().toISOString().slice(0, 10);
}

/** Look up a unit's abbreviation (falling back to its name) from its id. */
function unitAbbr(unitId: string | undefined | null, units: Unit[]): string {
    if (!unitId) return '';
    const u = units.find((x) => x.id === unitId);
    return u ? (u.abbreviation || u.name) : '';
}

/**
 * Compute the line's unit price FOR THE GIVEN TARGET UNIT — the piece resolveDefaultUnitPrice was
 * missing: a price on file is only ever correct against the unit it was quoted in (purchase_unit
 * for purchase_price, the item's own stock unit for cost_price). Whenever the PO line's unit
 * differs, the price must be rescaled via costPerBaseUnit, not copied as-is (e.g. 500/kg shown
 * unchanged against a line switched to "g" would be a 1000x overcharge).
 */
function computeUnitPriceForUnit(item: ItemResult, targetUnitAbbr: string, units: Unit[]): string {
    const itemBaseAbbr = unitAbbr(item.unit_id, units);
    if (item.purchase_price != null) {
        const basisUnit = item.purchase_unit || itemBaseAbbr;
        const derived = costPerBaseUnit(item.purchase_price, item.purchase_pack_size, basisUnit, targetUnitAbbr || basisUnit);
        if (derived != null) return String(derived);
    }
    if (item.cost_price != null) {
        const derived = costPerBaseUnit(item.cost_price, 1, itemBaseAbbr, targetUnitAbbr || itemBaseAbbr);
        if (derived != null) return String(derived);
    }
    // No price on file converts to this unit. Copying one quoted in another unit (500 per kg on a
    // line in g) is how 1000x purchase lines happen, so leave it blank for the buyer to type.
    return targetUnitAbbr ? '' : resolveDefaultUnitPrice(item);
}

/** SearchAddTable's option shape for the PO item picker — carries the full ItemResult so
 *  onAdd can run the same auto-fill logic (unit/price/cost-basis) the old per-row picker did. */
interface POItemOption extends SearchAddOption {
    item: ItemResult;
}

/** Searches inventory items for the top-of-form SearchAddTable, restocking-relevant types only
 *  (GOODS/INGREDIENT — see the type filter comment where this used to live on ItemSearchInput). */
async function searchPOItems(orgSlug: string, query: string, signal?: AbortSignal): Promise<POItemOption[]> {
    const res = await apiClient.get<{ data: ItemResult[]; total: number } | ItemResult[]>(
        `/api/v1/${orgSlug}/inventory/items`,
        { search: query, type: 'GOODS,INGREDIENT' },
        { signal },
    );
    const items = Array.isArray(res) ? res : (res as { data: ItemResult[] }).data ?? [];
    return items.map((item) => ({ id: item.id, label: item.name, hint: item.sku, item }));
}

/** Recompute a line's unitPrice for a newly selected unit, using its retained cost basis. */
function recalcUnitPriceForNewUnit(line: POLine, newUnitId: string, units: Unit[]): string {
    if (!line.costBasis) return line.unitPrice;
    const cb = line.costBasis;
    const pseudoItem: ItemResult = {
        id: line.itemId, sku: '', name: line.itemName,
        cost_price: cb.costPrice, purchase_price: cb.purchasePrice,
        purchase_pack_size: cb.purchasePackSize, purchase_unit: cb.purchaseUnit ?? undefined,
        unit_id: cb.itemUnitId ?? undefined,
    };
    return computeUnitPriceForUnit(pseudoItem, unitAbbr(newUnitId, units), units);
}

export default function PurchaseOrdersPage() {
    const params = useParams();
    const orgSlug = params?.orgSlug as string;
    // The box updates on every key; `search` (the debounced term) drives the request.
    const searchBox = useDebouncedSearch();
    const search = searchBox.term;
    const [statusFilter, setStatusFilter] = useState('');
    const [range, setRange] = useState<DateRange>({ from: '', to: '' });
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(20);
    const [selectedPO, setSelectedPO] = useState<string | null>(null);
    const [createOpen, setCreateOpen] = useState(false);
    const [amendingId, setAmendingId] = useState<string | null>(null);

    const [supplierId, setSupplierId] = useState('');
    // Display fallback for amend: the supplier's own record may live past the prefetched
    // page (see useSupplierSearch), so the combobox needs the name on hand directly rather
    // than relying on finding supplierId inside the loaded options.
    const [supplierName, setSupplierName] = useState('');
    const [expectedDate, setExpectedDate] = useState('');
    // Backdate-at-entry: defaults to today (a no-op), lower it to record a PO under the date it
    // was actually raised with the supplier (phone/in-person) rather than when it's entered here.
    const [orderDate, setOrderDate] = useState('');
    const [poNotes, setPoNotes] = useState('');
    const [payTermDays, setPayTermDays] = useState('');
    const [additionalShipping, setAdditionalShipping] = useState('');
    // Rows are created ONLY by picking an item in the SearchAddTable above the list (which both
    // creates and populates the row in one step) — starts empty, not a blank placeholder row.
    const [poLines, setPoLines] = useState<POLine[]>([]);

    const { data: suppliersPage } = useSuppliers(orgSlug);
    const searchSuppliers = useSupplierSearch(orgSlug);
    const { data: units, isPlaceholderData: unitsLoading } = useUnits(orgSlug);
    const suppliers = suppliersPage?.data;
    // Branch resolution: PO posts stock into a warehouse — default to the active outlet's,
    // require an explicit pick under "All Outlets". Amend overrides via setWarehouseId below.
    const activeWarehouse = useActiveWarehouse(orgSlug);
    const createSupplier = useCreateSupplier(orgSlug);
    const [addSupplierOpen, setAddSupplierOpen] = useState(false);
    const [addWarehouseOpen, setAddWarehouseOpen] = useState(false);
    const { data, isLoading, isError, refetch } = usePurchaseOrders(orgSlug, {
        search: search || undefined,
        status: (statusFilter || undefined) as POStatus | undefined,
        from: range.from || undefined,
        to: range.to || undefined,
        page,
        limit: pageSize,
    });
    const orders = data?.data;
    const { data: poDetail } = usePurchaseOrder(orgSlug, selectedPO ?? '');
    const createPO = useCreatePurchaseOrder(orgSlug);
    const amendPO = useAmendPurchaseOrder(orgSlug);
    const sendPO = useSendPurchaseOrder(orgSlug);
    const receivePO = useReceivePurchaseOrder(orgSlug);
    const cancelPO = useCancelPurchaseOrder(orgSlug);
    const closeShortPO = useCloseShortPurchaseOrder(orgSlug);
    const hardDeletePO = useHardDeletePurchaseOrder(orgSlug);
    const [confirmHardDelete, setConfirmHardDelete] = useState(false);
    const { data: poApproval } = useApprovalForObject(orgSlug, selectedPO ?? undefined);
    const submitForApproval = useSubmitPurchaseOrderForApproval(orgSlug);

    const { canAny, isPlatformOwner } = usePermissions();
    const canCreate = canAny([P.PURCHASES_ADD, P.PURCHASES_MANAGE]);
    const canChangePO = canAny([P.PURCHASES_CHANGE, P.PURCHASES_MANAGE]);
    // Mirrors inventory-api canOverrideBudget: approvals or procurement managers may send over budget.
    const canOverrideBudget = canAny([P.APPROVALS_MANAGE, 'inventory.procurement.manage']);

    const budgetSummary = (budget?: POBudgetCheck) => {
        const line = budget?.lines?.find((l) => l.action === budget.action) ?? budget?.lines?.[0];
        if (!line) return undefined;
        const kes = (v: number) => `KES ${Math.round(v).toLocaleString()}`;
        return `${line.budget_name}${line.line_name ? ` / ${line.line_name}` : ''}: ${kes(line.available)} available, this order needs ${kes(line.requested)}`;
    };

    // Sends the PO. Treasury's budget check can warn (sent, toast) or stop (409 OVER_BUDGET), in
    // which case approvers get a one-click resend with the override.
    const sendToSupplier = (id: string, overrideBudget = false) =>
        sendPO.mutate({ id, overrideBudget }, {
            onSuccess: (res) => {
                if (res?.budget?.action === 'warn' || (overrideBudget && res?.budget?.action === 'stop')) {
                    toast.warning('PO sent, but it exceeds the budget', { description: budgetSummary(res.budget) });
                } else {
                    toast.success('PO sent to supplier');
                }
            },
            onError: async (e: unknown) => {
                const data = (e as { response?: { status?: number; data?: { error?: string; budget?: POBudgetCheck } } })?.response;
                if (data?.status === 409 && data.data?.error === 'OVER_BUDGET') {
                    toast.error('This purchase order exceeds the available budget', {
                        description: budgetSummary(data.data.budget) ?? 'Ask an approver or procurement manager to send it.',
                        duration: 12_000,
                        action: canOverrideBudget && !overrideBudget
                            ? { label: 'Send over budget', onClick: () => sendToSupplier(id, true) }
                            : undefined,
                    });
                    return;
                }
                toast.error(await apiErrorMessage(e, 'Failed to send PO'));
            },
        });
    const canCancelPO = canAny([P.PURCHASES_DELETE, P.PURCHASES_MANAGE]);

    // Document preview (Print/Export) — reuses the shared-ui-lib PDF previewer (same as treasury-ui),
    // streaming the PO PDF from inventory-api's GET /purchase-orders/{id}/pdf.
    const { openPreview, previewProps } = useDocumentPreview({ onError: (m: string) => toast.error(m) });
    function previewPO(po: PurchaseOrder, format: DocFormat = 'pdf') {
        const url = `/api/v1/${orgSlug}/inventory/purchase-orders/${po.id}/pdf`;
        if (format === 'pdf') {
            openPreview(() => apiClient.getBlob(url, { format }), { fileName: `${po.po_number}.pdf`, title: po.po_number });
            return;
        }
        apiClient.getBlob(url, { format })
            .then((blob) => downloadBlob(blob, `${po.po_number}.${format}`))
            .catch(() => toast.error('Could not export purchase order. Please try again.'));
    }

    const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize));
    const paginatedItems = orders ?? [];

    useResetPageOnChange(setPage, [search, statusFilter, range, pageSize]);

    const columns = buildPurchaseOrderColumns({ onView: (po) => setSelectedPO(po.id), onPrint: (po) => previewPO(po) });

    // Appends a fully-populated row from a SearchAddTable pick — replaces the old "add a blank
    // row, then search inside it" flow (addPOLine/blankPOLine). Mirrors what the per-row
    // ItemSearchInput's onSelect used to do inline.
    // stockQty is how much to order in the item's stock unit; it becomes the line's quantity in the
    // unit the line is ordered in. A unit it cannot be converted to gives way to the stock unit.
    function addLineFromItem(item: ItemResult, stockQty = item.reorder_quantity ?? 0) {
        let defaultUnitId = resolveDefaultUnitId(item, units ?? []);
        let quantity: number | null = null;
        if (stockQty > 0) {
            const stock = { base_unit: unitAbbr(item.unit_id, units ?? []), unit_content_qty: item.unit_content_qty, unit_content_uom: item.unit_content_uom };
            quantity = stockToOrderQuantity(stock, stockQty, unitAbbr(defaultUnitId, units ?? []));
            if (quantity == null) {
                quantity = stockQty;
                defaultUnitId = item.unit_id ?? '';
            }
        }
        const boughtIn = (units ?? []).filter((u) => [u.abbreviation, u.name].some((n) => normalizeUnit(n) === normalizeUnit(item.purchase_unit)));
        if (item.purchase_unit && !boughtIn.some((u) => u.id === defaultUnitId)) {
            const lineUnit = unitAbbr(defaultUnitId, units ?? []) || 'no unit';
            toast.warning(boughtIn.length > 0
                ? `${item.name}: "${item.purchase_unit}" cannot be converted to ${lineUnit}`
                : `${item.name}: purchase unit "${item.purchase_unit}" is not in your units list`, {
                description: `The line uses ${lineUnit} instead. Check the unit, quantity and price before saving.`,
            });
        }
        setPoLines((prev) => [...prev, {
            itemId: item.id,
            itemName: item.name,
            unitId: defaultUnitId,
            unitPrice: computeUnitPriceForUnit(item, unitAbbr(defaultUnitId, units ?? []), units ?? []),
            quantity: quantity ? String(quantity) : '',
            costBasis: {
                costPrice: item.cost_price ?? null,
                purchasePrice: item.purchase_price ?? null,
                purchasePackSize: item.purchase_pack_size ?? null,
                purchaseUnit: item.purchase_unit ?? null,
                itemUnitId: item.unit_id ?? null,
            },
            currentSellingPrice: item.selling_price ?? null,
            newSellingPrice: '',
            priceScope: 'all_stock',
            // The item's own tax code and price convention are the likely ones; the buyer can change them.
            taxCode: item.tax_code_id ?? '',
            priceIncludesTax: !!item.tax_inclusive,
        }]);
    }

    // A new order handed over from Reorder Suggestions: open the dialog with those items, each
    // added the normal way (its purchase unit, cost and tax code), at the suggested quantity.
    // Runs once, after the units list has loaded.
    const prefillDone = useRef(false);
    useEffect(() => {
        if (prefillDone.current || !orgSlug || units === undefined || unitsLoading) return;
        prefillDone.current = true;
        const prefill = takePOPrefill();
        if (!prefill) return;
        setAmendingId(null);
        resetPOForm();
        if (prefill.supplierId) setSupplierId(prefill.supplierId);
        if (prefill.warehouseId) activeWarehouse.setWarehouseId(prefill.warehouseId);
        setCreateOpen(true);
        void (async () => {
            let missing = 0;
            for (const l of prefill.lines) {
                try {
                    const found = (await searchPOItems(orgSlug, l.sku)).find((o) => o.id === l.itemId);
                    if (!found) {
                        missing++;
                        continue;
                    }
                    addLineFromItem(found.item, l.quantity);
                } catch {
                    missing++;
                }
            }
            if (missing > 0) toast.warning(`${missing} suggested item(s) could not be added; add them from the search.`);
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- one-time hand-off once units load
    }, [orgSlug, units, unitsLoading]);

    function removePOLine(idx: number) {
        setPoLines(poLines.filter((_, i) => i !== idx));
    }

    function updatePOLine(idx: number, field: keyof POLine, value: string) {
        const updated = [...poLines];
        updated[idx] = { ...updated[idx], [field]: value };
        setPoLines(updated);
    }

    function resetPOForm() {
        setSupplierId('');
        setSupplierName('');
        activeWarehouse.reset();
        setExpectedDate('');
        setOrderDate(todayStr());
        setPoNotes('');
        setPayTermDays('');
        setAdditionalShipping('');
        setPoLines([]);
    }

    function closePODialog() {
        setCreateOpen(false);
        setAmendingId(null);
        resetPOForm();
    }

    function startCreate() {
        setAmendingId(null);
        resetPOForm();
        setCreateOpen(true);
    }

    // startAmend pre-fills the create dialog with an existing PO's lines and switches the
    // submit path to /amend. Amend replaces ALL lines server-side, so we seed every line.
    function startAmend(po: PurchaseOrder) {
        setSelectedPO(null); // leave the detail view; the dialog lives in the list view
        setAmendingId(po.id);
        setSupplierId(po.supplier_id);
        setSupplierName(po.supplier_name ?? '');
        activeWarehouse.setWarehouseId(po.warehouse_id);
        setExpectedDate(po.expected_date ? po.expected_date.slice(0, 10) : '');
        setOrderDate(effectivePODate(po).slice(0, 10));
        setPoNotes(po.notes ?? '');
        setPayTermDays(po.pay_term_days != null ? String(po.pay_term_days) : '');
        setAdditionalShipping((po.additional_shipping_charges ?? 0) > 0 ? String(po.additional_shipping_charges) : '');
        setPoLines(
            (po.line_items ?? []).map((li) => ({
                itemId: li.item_id,
                itemName: li.item_name ?? '',
                quantity: String(li.quantity),
                unitPrice: String(li.unit_cost),
                unitId: li.unit_id ?? '',
                newSellingPrice: li.new_selling_price != null ? String(li.new_selling_price) : '',
                priceScope: li.price_scope ?? 'all_stock',
                currentSellingPrice: li.current_selling_price ?? null,
                taxCode: li.tax_code ?? '',
                priceIncludesTax: !!li.price_includes_tax,
            }))
        );
        setCreateOpen(true);
    }

    function handlePOSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!supplierId) { toast.error('Select a supplier'); return; }
        if (!activeWarehouse.warehouseId || activeWarehouse.unresolved) { toast.error('Select a warehouse'); return; }
        const lines = poLines
            .filter((l) => l.itemId && parseFloat(l.quantity) > 0)
            .map((l) => {
                const newPrice = l.newSellingPrice.trim() ? parseDecimal(l.newSellingPrice) : undefined;
                return {
                    item_id: l.itemId,
                    quantity: parseDecimal(l.quantity),
                    unit_cost: parseDecimal(l.unitPrice),
                    unit_id: l.unitId || undefined,
                    new_selling_price: newPrice && newPrice > 0 ? newPrice : undefined,
                    price_scope: newPrice && newPrice > 0 ? l.priceScope : undefined,
                    tax_code: l.taxCode.trim() || undefined,
                    price_includes_tax: l.taxCode.trim() ? l.priceIncludesTax : undefined,
                };
            });
        if (lines.length === 0) { toast.error('Add at least one item'); return; }

        const payload: CreatePOInput = {
            supplier_id: supplierId,
            warehouse_id: activeWarehouse.warehouseId,
            expected_date: expectedDate || undefined,
            // Omit when it's just today (the default) — matches the pre-feature request shape
            // exactly unless the user actually backdated it.
            order_date: orderDate && orderDate !== todayStr() ? orderDate : undefined,
            notes: poNotes.trim() || undefined,
            pay_term_days: parseInt(payTermDays) > 0 ? parseInt(payTermDays) : undefined,
            additional_shipping_charges: parseDecimal(additionalShipping) > 0 ? parseDecimal(additionalShipping) : undefined,
            line_items: lines,
        };
        savePO(payload);
    }

    // The price guard's answer to the last save, and the payload to resend once the user confirms.
    const [priceGuard, setPriceGuard] = useState<PriceGuardResponse | null>(null);
    const [pendingPO, setPendingPO] = useState<CreatePOInput | null>(null);
    function onSaveError(fallback: string, payload: CreatePOInput) {
        return async (e: unknown) => {
            const g = priceGuardFromError(e);
            if (g) { setPriceGuard(g); setPendingPO(payload); return; }
            toast.error(await apiErrorMessage(e, fallback));
        };
    }

    function savePO(payload: CreatePOInput) {
        const done = () => { setPriceGuard(null); setPendingPO(null); };
        if (amendingId) {
            amendPO.mutate({ id: amendingId, data: payload }, {
                onSuccess: (res) => {
                    done();
                    if (res?.returned_to_draft) {
                        toast.warning('Purchase order amended and returned to draft', {
                            description: 'The total or supplier changed, so send it to the supplier again (approval and budget are re-checked).',
                        });
                    } else {
                        toast.success('Purchase order amended');
                    }
                    closePODialog();
                },
                onError: onSaveError('Failed to amend purchase order', payload),
            });
            return;
        }

        createPO.mutate(payload, {
            onSuccess: () => { done(); toast.success('Purchase order created'); closePODialog(); },
            onError: onSaveError('Failed to create purchase order', payload),
        });
    }

    // Drawer action gating — derived when a PO is selected.
    const isPOBusy = sendPO.isPending || receivePO.isPending || cancelPO.isPending || closeShortPO.isPending;
    const dStatus = poDetail?.status;
    // A goods receipt already open on this order (draft, usually awaiting approval). While it is
    // open the order is being received: no second receipt, no amend, no cancel. The server
    // enforces the same rules (409 RECEIPT_OPEN); this just stops offering them.
    const openReceipt = poDetail?.open_receipt;
    const receiptAwaitingApproval = openReceipt?.approval_status === 'pending';
    const nothingReceived = (poDetail?.line_items ?? []).every((l) => (l.received_qty ?? 0) === 0);
    const canSend = canChangePO && dStatus === 'draft' && !openReceipt;
    // Mark Received stays available for an approved (or approval-free) open receipt: the server
    // posts that receipt instead of opening another one.
    const canReceive = canChangePO && !receiptAwaitingApproval
        && (dStatus === 'sent' || dStatus === 'partially_received' || dStatus === 'draft');
    const canCancel = canCancelPO && !openReceipt && (dStatus === 'draft' || dStatus === 'sent');
    // Part of the order arrived and the supplier will not send the rest (a shortage, not damage):
    // settle it for what came instead of leaving it partially received forever.
    const canCloseShort = canChangePO && !openReceipt && dStatus === 'partially_received';
    // Amend: a draft, or a sent order with nothing received and no receipt open. Changing a sent
    // order's total or supplier sends it back to draft so approval and budget run again.
    const canAmend = canChangePO && !openReceipt && nothingReceived && (dStatus === 'draft' || dStatus === 'sent');
    // Approval-matrix awareness: offer "Submit for Approval" on drafts with no live request. A
    // rejected order is amended and submitted again; an approval that was already used to send the
    // order (executed_at set) does not cover a draft that came back, so that needs a new request too.
    const approvalStatus = poApproval?.status;
    const approvalLive = approvalStatus === 'pending' || (approvalStatus === 'approved' && !poApproval?.executed_at);
    const showSubmit = canChangePO && dStatus === 'draft' && !approvalLive;

    return (
        <>
        <div className="p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">Purchase Orders</h1>
                    <p className="text-muted-foreground mt-1">Track orders from your suppliers</p>
                </div>
                <div className="flex gap-2">
                    <Link href={`/${orgSlug}/purchase-orders/analytics`}><Button variant="outline"><BarChart3 className="h-4 w-4 mr-2" /> Analytics</Button></Link>
                    {canCreate && (
                        <Button onClick={startCreate}>
                            <Plus className="h-4 w-4 mr-2" />
                            New Order
                        </Button>
                    )}
                </div>
            </div>

            <Card>
                <CardHeader>
                    <div className="flex flex-col sm:flex-row gap-3">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Search by PO number or supplier..."
                                {...searchBox.inputProps}
                                className="pl-10"
                            />
                        </div>
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="rounded-md border border-input bg-background px-3 py-2 text-sm sm:w-52"
                            aria-label="Filter by status"
                        >
                            <option value="">All statuses</option>
                            <option value="draft">Draft (incl. auto-reorder)</option>
                            <option value="sent">Sent</option>
                            <option value="partially_received">Partially received</option>
                            <option value="received">Received</option>
                            <option value="cancelled">Cancelled</option>
                        </select>
                        <DateRangePicker value={range} onChange={setRange} className="sm:w-56" />
                    </div>
                </CardHeader>
                <CardContent className="p-0">
                    <div className="px-2 pb-2">
                        <DataTable<PurchaseOrder>
                            columns={columns}
                            rows={paginatedItems}
                            rowKey={(po) => po.id}
                            loading={isLoading}
                            loadingRows={8}
                            error={isError}
                            onRetry={() => refetch()}
                            onRowClick={(po) => setSelectedPO(po.id)}
                            emptyText="No purchase orders found"
                            storageKey="purchase-orders-col-prefs"
                            page={page}
                            totalPages={totalPages}
                            onPageChange={setPage}
                            total={data?.total}
                            pageSize={pageSize}
                            onPageSizeChange={setPageSize}
                        />
                    </div>
                </CardContent>
            </Card>
        </div>

        {createOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center">
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={closePODialog} />
                <div className="relative z-50 w-full max-w-3xl mx-4 max-h-[90vh] overflow-y-auto">
                    <Card>
                        <CardHeader>
                            <div className="flex items-center justify-between">
                                <h2 className="text-lg font-semibold">{amendingId ? 'Amend Purchase Order' : 'New Purchase Order'}</h2>
                                <button
                                    onClick={closePODialog}
                                    className="p-1 rounded-lg hover:bg-accent transition-colors"
                                >
                                    <X className="h-5 w-5 text-muted-foreground" />
                                </button>
                            </div>
                        </CardHeader>
                        <CardContent>
                            <form onSubmit={handlePOSubmit} className="space-y-4">
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <label className="text-sm font-medium">Supplier *</label>
                                        <CreatableSelect
                                            value={supplierId}
                                            valueLabel={supplierName}
                                            onChange={(id) => { setSupplierId(id); setSupplierName(''); }}
                                            options={(suppliers ?? []).map(supplierOption)}
                                            placeholder="Select supplier..."
                                            required
                                            onAddClick={() => setAddSupplierOpen(true)}
                                            addLabel="Add supplier"
                                            onRemoteSearch={searchSuppliers}
                                        />
                                        <SupplierBalanceNote orgSlug={orgSlug} supplierId={supplierId} />
                                    </div>
                                    <ActiveWarehousePicker
                                        active={activeWarehouse}
                                        required
                                        onAddNew={() => setAddWarehouseOpen(true)}
                                    />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                                    <div className="space-y-2">
                                        <label className="text-sm font-medium">Order Date</label>
                                        <Input
                                            type="date"
                                            value={orderDate}
                                            max={todayStr()}
                                            onChange={(e) => setOrderDate(e.target.value)}
                                        />
                                        <p className="text-xs text-muted-foreground">Defaults to today — back-date if this order was actually placed earlier.</p>
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-sm font-medium">Expected Delivery</label>
                                        <Input
                                            type="date"
                                            value={expectedDate}
                                            onChange={(e) => setExpectedDate(e.target.value)}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-sm font-medium">Pay Term (days)</label>
                                        <Input
                                            type="number"
                                            min="0"
                                            placeholder="30"
                                            value={payTermDays}
                                            onChange={(e) => setPayTermDays(e.target.value)}
                                        />
                                        <p className="text-xs text-muted-foreground">Supplier bill due date = receipt + pay term.</p>
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-sm font-medium">Additional Shipping</label>
                                        <Input
                                            type="number"
                                            min="0"
                                            step={DECIMAL_STEP}
                                            placeholder="0.00"
                                            value={additionalShipping}
                                            onChange={(e) => setAdditionalShipping(e.target.value)}
                                        />
                                    </div>
                                </div>

                                <div className="space-y-3">
                                    <label className="text-sm font-medium">Line Items *</label>
                                    {/* Purchase orders restock stock-tracked items — GOODS/INGREDIENT only, so e.g.
                                        "Beef" the raw ingredient isn't buried under a dozen "Beef ..." menu items
                                        that can't actually be purchased as stock. Picking a result both creates AND
                                        populates the row below in one step (see addLineFromItem). */}
                                    <SearchAddTable<POItemOption>
                                        onSearch={(q, ctx) => searchPOItems(orgSlug, q, ctx?.signal)}
                                        onAdd={(option) => addLineFromItem(option.item)}
                                        excludeIds={poLines.filter((l) => l.itemId).map((l) => l.itemId)}
                                        placeholder="Search item to add..."
                                    />
                                    {poLines.map((line, idx) => (
                                        <div key={idx} className="space-y-2 p-3 rounded-lg border border-border">
                                            <p className="text-sm font-medium">{line.itemName}</p>
                                            <div className="grid grid-cols-4 gap-2 items-center">
                                                <div className="space-y-1">
                                                    <label className="text-xs text-muted-foreground">Qty</label>
                                                    <Input
                                                        type="number"
                                                        min="0"
                                                        step={DECIMAL_STEP}
                                                        placeholder="1"
                                                        value={line.quantity}
                                                        onChange={(e) => updatePOLine(idx, 'quantity', e.target.value)}
                                                    />
                                                </div>
                                                <div className="space-y-1">
                                                    <label className="text-xs text-muted-foreground">Unit</label>
                                                    <SearchableCombobox
                                                        options={(units ?? []).map((u) => ({
                                                            value: u.id,
                                                            label: u.abbreviation || u.name,
                                                            hint: u.abbreviation ? u.name : undefined,
                                                        }))}
                                                        value={line.unitId}
                                                        onChange={(newUnitId) => {
                                                            const updated = [...poLines];
                                                            updated[idx] = {
                                                                ...updated[idx],
                                                                unitId: newUnitId,
                                                                // Rescale the price for the newly selected unit — see
                                                                // recalcUnitPriceForNewUnit / computeUnitPriceForUnit above.
                                                                unitPrice: recalcUnitPriceForNewUnit(updated[idx], newUnitId, units ?? []),
                                                            };
                                                            setPoLines(updated);
                                                        }}
                                                        placeholder="Unit"
                                                        searchPlaceholder="Search units…"
                                                    />
                                                </div>
                                                <div className="space-y-1">
                                                    <label className="text-xs text-muted-foreground">
                                                        Unit Cost
                                                        {(() => {
                                                            const lastCost = line.costBasis?.purchasePrice ?? line.costBasis?.costPrice;
                                                            return lastCost != null ? <span className="ml-1 text-[11px] font-medium text-foreground/70">(last paid {lastCost.toFixed(2)})</span> : null;
                                                        })()}
                                                    </label>
                                                    <Input
                                                        type="number"
                                                        min="0"
                                                        step={DECIMAL_STEP}
                                                        placeholder="0.00"
                                                        value={line.unitPrice}
                                                        onChange={(e) => updatePOLine(idx, 'unitPrice', e.target.value)}
                                                    />
                                                </div>
                                                <div className="flex items-end pb-0.5">
                                                    {poLines.length > 1 && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            className="text-destructive hover:text-destructive"
                                                            onClick={() => removePOLine(idx)}
                                                        >
                                                            <Minus className="h-4 w-4" />
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>

                                            {line.itemId && (
                                                <POLineTaxFields
                                                    orgSlug={orgSlug}
                                                    taxCode={line.taxCode}
                                                    priceIncludesTax={line.priceIncludesTax}
                                                    onChange={(patch) => {
                                                        const updated = [...poLines];
                                                        updated[idx] = { ...updated[idx], ...patch };
                                                        setPoLines(updated);
                                                    }}
                                                />
                                            )}

                                            {/* Selling-price adjustment — decide it now, while placing the order; it's
                                                carried through (still editable) to the goods receipt when this line is
                                                actually received, and applied only then. Always visible (not a
                                                collapsed disclosure) — this is a first-class part of ordering, not an
                                                easy-to-miss extra. */}
                                            {line.itemId && (
                                                <div className={`rounded-lg border-2 p-2.5 space-y-2 ${line.newSellingPrice.trim() ? 'border-primary/50 bg-primary/6' : 'border-dashed border-primary/25 bg-primary/2'}`}>
                                                    <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                                        <DollarSign className="h-3.5 w-3.5 text-primary" />
                                                        Selling price adjustment
                                                    </div>
                                                    <div className="grid grid-cols-4 gap-2 items-center">
                                                        <label className="col-span-2 text-[11px] font-medium text-muted-foreground">
                                                            New selling price
                                                            {line.currentSellingPrice != null && (
                                                                <span className="ml-1 font-semibold text-foreground">(current: {line.currentSellingPrice.toFixed(2)})</span>
                                                            )}
                                                        </label>
                                                        <Input
                                                            className="col-span-2"
                                                            type="number"
                                                            min="0"
                                                            step={DECIMAL_STEP}
                                                            placeholder={line.currentSellingPrice != null ? line.currentSellingPrice.toFixed(2) : 'Optional'}
                                                            value={line.newSellingPrice}
                                                            onChange={(e) => {
                                                                const updated = [...poLines];
                                                                updated[idx] = { ...updated[idx], newSellingPrice: e.target.value };
                                                                setPoLines(updated);
                                                            }}
                                                        />
                                                    </div>
                                                    {line.newSellingPrice.trim() && (
                                                        <div className="space-y-1 rounded-lg border border-border bg-background p-2">
                                                            <label className="flex items-start gap-2 text-[11px]">
                                                                <input
                                                                    type="radio"
                                                                    className="mt-0.5"
                                                                    name={`po-price-scope-${idx}`}
                                                                    checked={line.priceScope === 'all_stock'}
                                                                    onChange={() => {
                                                                        const updated = [...poLines];
                                                                        updated[idx] = { ...updated[idx], priceScope: 'all_stock' };
                                                                        setPoLines(updated);
                                                                    }}
                                                                />
                                                                <span><span className="font-medium text-foreground">Update price for all stock</span> — applies the moment this order is received, including units already in stock.</span>
                                                            </label>
                                                            <label className="flex items-start gap-2 text-[11px]">
                                                                <input
                                                                    type="radio"
                                                                    className="mt-0.5"
                                                                    name={`po-price-scope-${idx}`}
                                                                    checked={line.priceScope === 'new_stock_only'}
                                                                    onChange={() => {
                                                                        const updated = [...poLines];
                                                                        updated[idx] = { ...updated[idx], priceScope: 'new_stock_only' };
                                                                        setPoLines(updated);
                                                                    }}
                                                                />
                                                                <span><span className="font-medium text-foreground">Only for new stock</span> — existing stock keeps selling at {line.currentSellingPrice != null ? line.currentSellingPrice.toFixed(2) : 'its current price'} until it sells out, then the new price takes over automatically.</span>
                                                            </label>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>

                                <div className="space-y-2">
                                    <label className="text-sm font-medium">Notes</label>
                                    <textarea
                                        placeholder="Optional notes..."
                                        value={poNotes}
                                        onChange={(e) => setPoNotes(e.target.value)}
                                        rows={2}
                                        className="w-full rounded-lg border border-input bg-transparent px-4 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none resize-none"
                                    />
                                </div>

                                <div className="flex gap-3 pt-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="flex-1"
                                        onClick={closePODialog}
                                    >
                                        Cancel
                                    </Button>
                                    <Button type="submit" className="flex-1" disabled={createPO.isPending || amendPO.isPending}>
                                        {amendingId
                                            ? (amendPO.isPending ? 'Saving...' : 'Save Changes')
                                            : (createPO.isPending ? 'Creating...' : 'Create Order')}
                                    </Button>
                                </div>
                            </form>
                        </CardContent>
                    </Card>
                </div>
            </div>
        )}

        {addSupplierOpen && (
            <SupplierFormDialog
                editing={null}
                isPending={createSupplier.isPending}
                onClose={() => setAddSupplierOpen(false)}
                onSubmit={(data) => createSupplier.mutate(data, {
                    onSuccess: (s) => { toast.success('Supplier created'); setSupplierId(s.id); setSupplierName(s.name); setAddSupplierOpen(false); },
                    onError: async (e) => toast.error(await apiErrorMessage(e, 'Failed to create supplier')),
                })}
            />
        )}

        {addWarehouseOpen && (
            <WarehouseQuickCreateDialog
                orgSlug={orgSlug}
                onClose={() => setAddWarehouseOpen(false)}
                onCreated={(wh) => { activeWarehouse.setWarehouseId(wh.id); setAddWarehouseOpen(false); }}
            />
        )}

        <DetailDrawer
            open={!!selectedPO}
            onClose={() => setSelectedPO(null)}
            loading={!!selectedPO && !poDetail}
            title={poDetail?.po_number ?? 'Purchase Order'}
            subtitle={poDetail?.supplier_name}
            badges={poDetail && (
                <>
                    <Badge variant={STATUS_VARIANT[poDetail.status] ?? 'default'}>
                        {STATUS_LABEL[poDetail.status] ?? poDetail.status}
                    </Badge>
                    {poApproval && approvalStatus && (
                        <Badge variant={approvalStatus === 'approved' ? 'success' : approvalStatus === 'rejected' ? 'error' : 'warning'}>
                            <ShieldCheck className="h-3 w-3 mr-1" />
                            {/* Approval does not send the order: staff press Send (the budget check
                                runs with the sender's rights), so an unused approval reads
                                "Approved, ready to send". */}
                            {approvalStateLabel(poApproval, 'send')}
                        </Badge>
                    )}
                </>
            )}
            fields={poDetail ? [
                { label: 'Supplier', value: poDetail.supplier_name },
                { label: 'Warehouse', value: poDetail.warehouse_name ?? '—' },
                {
                    label: 'Date',
                    value: isOverriddenPODate(poDetail)
                        ? `${new Date(effectivePODate(poDetail)).toLocaleDateString()} (entered ${new Date(poDetail.created_at).toLocaleDateString(undefined, { timeZone: getActiveTimeZone() })})`
                        : new Date(effectivePODate(poDetail)).toLocaleDateString(),
                },
                { label: 'Total', value: poDetail.total_amount.toLocaleString() },
                { label: 'Notes', value: poDetail.notes, full: true, hideIfEmpty: true },
            ] : []}
            actions={poDetail && (
                <>
                    <DocFormatMenu label="Print / Export" onSelect={(format) => previewPO(poDetail, format)} />
                    {showSubmit && (
                        <Button size="sm" variant="outline" disabled={submitForApproval.isPending}
                            onClick={() => submitForApproval.mutate(poDetail.id, {
                                onSuccess: (res) => toast.success(res.approval_required ? 'Submitted for approval' : 'No approval rule matches — you can send this order directly'),
                                onError: async (e) => toast.error(await apiErrorMessage(e, 'Failed to submit for approval')),
                            })}>
                            <ShieldCheck className="h-4 w-4 mr-2" /> Submit for Approval
                        </Button>
                    )}
                    {canAmend && (
                        <Button size="sm" variant="outline" disabled={isPOBusy} onClick={() => startAmend(poDetail)}>Amend</Button>
                    )}
                    {canSend && (
                        <Button size="sm" disabled={isPOBusy}
                            onClick={() => sendToSupplier(poDetail.id)}>
                            Send to Supplier
                        </Button>
                    )}
                    {receiptAwaitingApproval && (
                        <Badge variant="warning">
                            <ShieldCheck className="h-3 w-3 mr-1" />
                            Awaiting receipt approval · {openReceipt?.grn_number}
                        </Badge>
                    )}
                    {canReceive && (
                        <Button size="sm" variant="outline" disabled={isPOBusy}
                            onClick={() => receivePO.mutate({ id: poDetail.id }, {
                                onSuccess: () => toast.success('PO received, stock updated'),
                                onError: async (e) => {
                                    // 409 APPROVAL_REQUIRED / APPROVAL_PENDING is not a failure: the
                                    // receipt is recorded and waits for sign-off; it posts on approval.
                                    const code = (e as { response?: { status?: number; data?: { error?: string } } })?.response;
                                    if (code?.status === 409 && (code.data?.error === 'APPROVAL_REQUIRED' || code.data?.error === 'APPROVAL_PENDING')) {
                                        toast.info('Receipt recorded and sent for approval. Stock is added as soon as it is approved.');
                                        return;
                                    }
                                    toast.error(await apiErrorMessage(e, 'Failed to receive PO'));
                                },
                            })}>
                            {openReceipt?.approval_status === 'approved' ? `Post approved receipt ${openReceipt.grn_number}` : 'Mark Received'}
                        </Button>
                    )}
                    {canCancel && (
                        <Button size="sm" variant="outline" className="text-destructive border-destructive/30 hover:bg-destructive/10" disabled={isPOBusy}
                            onClick={() => {
                                if (!confirm('Cancel this purchase order?')) return;
                                cancelPO.mutate(poDetail.id, {
                                    onSuccess: () => { toast.success('PO cancelled'); setSelectedPO(null); },
                                    onError: async (e) => toast.error(await apiErrorMessage(e, 'Failed to cancel PO')),
                                });
                            }}>
                            Cancel Order
                        </Button>
                    )}
                    {canCloseShort && (
                        <Button size="sm" variant="outline" disabled={isPOBusy}
                            title="The supplier will not send the rest. Stock keeps what was received."
                            onClick={() => {
                                const reason = window.prompt('Close this order short? What was received stays in stock and the rest is no longer expected.\n\nWhy will the rest not come? (optional, e.g. supplier out of stock)', '');
                                if (reason === null) return;
                                closeShortPO.mutate({ id: poDetail.id, reason }, {
                                    onSuccess: (res) => {
                                        const n = res.not_delivered?.length ?? 0;
                                        toast.success(`Order closed short: ${n} line${n === 1 ? '' : 's'} not delivered recorded`);
                                    },
                                    onError: async (e) => toast.error(await apiErrorMessage(e, 'Failed to close the order short')),
                                });
                            }}>
                            Close Short
                        </Button>
                    )}
                    {/* Platform owners only (signed is_platform_owner claim). The API refuses once
                        stock was received or a purchase return exists. */}
                    {isPlatformOwner && poDetail.status !== 'received' && poDetail.status !== 'partially_received' && (
                        <Button size="sm" variant="outline" className="text-destructive border-destructive/30 hover:bg-destructive/10"
                            disabled={isPOBusy || hardDeletePO.isPending}
                            onClick={() => setConfirmHardDelete(true)}>
                            Delete permanently
                        </Button>
                    )}
                </>
            )}
        >
            {poDetail && (
                <>
                    <div className="space-y-2">
                        <h3 className="text-sm font-semibold">Line Items</h3>
                        <div className="overflow-x-auto rounded-lg border border-border">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="border-b border-border bg-muted/30">
                                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Item</th>
                                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Qty</th>
                                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Unit</th>
                                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Recv</th>
                                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Unit Cost</th>
                                        <th className="text-right px-3 py-2 font-medium text-muted-foreground">Total</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {(poDetail.line_items?.length ?? 0) === 0 ? (
                                        <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">No line items</td></tr>
                                    ) : (
                                        poDetail.line_items?.map((line) => (
                                            <tr key={line.id}>
                                                <td className="px-3 py-2">
                                                    <div className="font-medium">{line.item_name ?? '—'}</div>
                                                    {line.item_sku && <div className="font-mono text-xs text-muted-foreground">{line.item_sku}</div>}
                                                </td>
                                                <td className="px-3 py-2 text-right tabular-nums">{line.quantity}</td>
                                                <td className="px-3 py-2 text-muted-foreground">{line.unit || '—'}</td>
                                                <td className="px-3 py-2 text-right tabular-nums">
                                                    {line.received_qty ?? 0}
                                                    {(line.closed_qty ?? 0) > 0 && (
                                                        <div className="text-[11px] text-amber-600">{line.closed_qty} not delivered</div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-right tabular-nums">{line.unit_cost.toLocaleString()}</td>
                                                <td className="px-3 py-2 text-right font-semibold tabular-nums">{line.total_cost.toLocaleString()}</td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                                {(poDetail.line_items?.length ?? 0) > 0 && (
                                    <tfoot>
                                        <tr className="border-t-2 border-border bg-muted/30">
                                            <td colSpan={5} className="px-3 py-2 text-right font-semibold">Grand Total</td>
                                            <td className="px-3 py-2 text-right font-bold tabular-nums">{poDetail.total_amount.toLocaleString()}</td>
                                        </tr>
                                    </tfoot>
                                )}
                            </table>
                        </div>
                    </div>
                    <ThreeWayMatchPanel org={orgSlug} poId={poDetail.id} />
                </>
            )}
        </DetailDrawer>

        <PriceGuardDialog
            guard={priceGuard}
            onClose={() => { setPriceGuard(null); setPendingPO(null); }}
            onConfirm={(why) => {
                if (pendingPO) savePO({ ...pendingPO, confirm_price_deviation: true, price_deviation_reason: why });
            }}
        />

        <ConfirmDialog
            open={confirmHardDelete && !!poDetail}
            variant="danger"
            title={`Delete ${poDetail?.po_number ?? 'this order'} permanently?`}
            description="This removes the order, its lines, its draft and cancelled goods receipts and every approval for them. It cannot be undone. Orders with received stock or a purchase return cannot be deleted."
            confirmLabel="Delete permanently"
            onCancel={() => setConfirmHardDelete(false)}
            onConfirm={() => {
                if (!poDetail) return;
                setConfirmHardDelete(false);
                hardDeletePO.mutate(poDetail.id, {
                    onSuccess: () => { toast.success('Purchase order deleted'); setSelectedPO(null); },
                    onError: async (e) => toast.error(await apiErrorMessage(e, 'Failed to delete purchase order')),
                });
            }}
        />

        <PdfPreview {...previewProps} />
        </>
    );
}
