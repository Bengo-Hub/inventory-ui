'use client';

import { Badge, Button, Card, CardContent, CardHeader, Input } from '@/components/ui/base';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ItemSearchInput } from '@/components/inventory/ItemSearchInput';
import { useStockPage, useCreateAdjustment, useCreateBreakdown, useAdjustments, useBreakBulkChildren } from '@/hooks/useStock';
import { useItems, useMarkItemEOL, useRestoreItemEOL } from '@/hooks/useItems';
import { EOL_RETENTION_DAYS, type Item } from '@/lib/api/items';
import { useActiveWarehouse } from '@/hooks/useActiveWarehouse';
import { CreatableSelect } from '@/components/inventory/CreatableSelect';
import { useCategories } from '@/hooks/useCategories';
import { useUnits } from '@/hooks/useUnits';
import { RecipeHealthBanner } from '@/components/inventory/RecipeHealthBanner';
import { SubscriptionGate } from '@/components/subscription/subscription-gate';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { StockLevel, StockListParams } from '@/lib/api/stock';
import { DataTable, type BulkAction } from '@bengo-hub/shared-ui-lib/data-table';
import { SearchableCombobox } from '@bengo-hub/shared-ui-lib/combobox';
import { BulkAdjustStockDialog, type BulkAdjustStockItem } from '@/components/inventory/BulkAdjustStockDialog';
import { buildStockColumns, stockStatus, stockLabel } from './stock-columns';
import { buildEOLColumns } from './eol-columns';
import { AlertTriangle, BookOpen, FileSpreadsheet, History, Minus, Plus, RefreshCw, Search, Split } from 'lucide-react';
import { StockExportDialog } from '@/components/inventory/ExportDialogs';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useResetPageOnChange } from '@/hooks/use-reset-page-on-change';
import { useDebouncedSearch } from '@bengo-hub/shared-ui-lib/search';
import { toast } from 'sonner';
import { apiErrorMessage } from '@/lib/api/error-message';
import { approvalGateFromError } from '@/lib/api/approvals';
import { usePermissions, P } from '@/hooks/usePermissions';
import { DECIMAL_STEP, localDateInput, parseDecimal } from '@/lib/utils';
import { adjustmentDateParam } from '@/lib/adjustment-date';
import { AdjustmentDateField } from '@/components/inventory/AdjustmentDateField';

// Only stockable item types appear on stock levels (mirrors the backend
// stockableTypes filter); services/vouchers/recipes never hold balances.
const STOCKABLE_TYPES = ['GOODS', 'INGREDIENT', 'EQUIPMENT'] as const;

type StatusFilter = 'all' | 'low' | 'out' | 'negative';

const REASON_OPTIONS = [
    { value: 'correction', label: 'Count Correction' },
    { value: 'damaged', label: 'Damaged Goods' },
    { value: 'expired', label: 'Expired / Spoiled' },
    { value: 'shrinkage', label: 'Theft / Unexplained Loss' },
    { value: 'found', label: 'Found / Surplus Discovered' },
    { value: 'initial_count', label: 'Initial Stock Count' },
    { value: 'return', label: 'Customer Return' },
    { value: 'other', label: 'Other' },
];

function StockDrawer({
    item,
    orgSlug,
    onClose,
    canAdjust,
    initialAction,
    onViewHistory,
}: {
    item: StockLevel;
    orgSlug: string;
    onClose: () => void;
    canAdjust: boolean;
    initialAction?: 'adjust' | 'breakdown';
    onViewHistory?: () => void;
}) {
    const [adjType, setAdjType] = useState<'add' | 'remove'>('add');
    const [adjItemSku, setAdjItemSku] = useState(item.sku);
    const [adjItemName, setAdjItemName] = useState(item.item_name);
    const [adjQty, setAdjQty] = useState('');
    const [adjReason, setAdjReason] = useState('');
    const [adjNotes, setAdjNotes] = useState('');
    const [adjWarehouseId, setAdjWarehouseId] = useState(item.warehouse_id ?? '');
    const [adjUnitId, setAdjUnitId] = useState(item.unit_id ?? '');
    // Today = a normal adjustment; an earlier day back-dates it (see AdjustmentDateField).
    const [adjDate, setAdjDate] = useState(() => localDateInput(0));
    const [showAdjForm, setShowAdjForm] = useState(initialAction === 'adjust');

    // Breakdown (bulk pack -> retail units): the clicked row is the parent SKU.
    const [showBreakdownForm, setShowBreakdownForm] = useState(initialAction === 'breakdown');
    const [bdChildSku, setBdChildSku] = useState('');
    const [bdChildName, setBdChildName] = useState('');
    const [bdParentQty, setBdParentQty] = useState('');
    const [bdConversion, setBdConversion] = useState('');
    const [bdNotes, setBdNotes] = useState('');

    // Scoped to the caller's own outlet, not every warehouse tenant-wide — an adjustment must
    // target exactly one real warehouse (the "All" option this used to offer was nonsensical
    // for a single-location mutation; the row's own warehouse is still the default below).
    const { options: warehouseOptions } = useActiveWarehouse(orgSlug);
    const { data: units } = useUnits(orgSlug);
    const { data: itemAdjPage } = useAdjustments(orgSlug, { item_id: item.id, limit: 5 });
    const itemAdj = itemAdjPage?.data;
    const createAdj = useCreateAdjustment(orgSlug);
    const createBreakdown = useCreateBreakdown(orgSlug);
    // A pack linked from a loose item ("Sold loose from a pack" on the item form) prefills the
    // child and units per pack, so a manual opening matches what a sale would open. Filled once,
    // during render, like the page reset in use-reset-page-on-change.
    const { data: bulkChildren } = useBreakBulkChildren(orgSlug, item.id, showBreakdownForm);
    const [bdPrefilled, setBdPrefilled] = useState(false);
    const linkedChild = bulkChildren?.items?.[0];
    if (showBreakdownForm && linkedChild && !bdPrefilled && !bdChildSku) {
        setBdPrefilled(true);
        setBdChildSku(linkedChild.sku);
        setBdChildName(linkedChild.name);
        setBdConversion(String(linkedChild.units_per_parent));
    }

    const status = stockStatus(item.available, item.reorder_point, item.type);

    function handleAdjSubmit(e: React.FormEvent) {
        e.preventDefault();
        const qty = parseDecimal(adjQty);
        if (!adjItemSku || isNaN(qty) || qty <= 0 || !adjReason) {
            toast.error('Fill in all required fields');
            return;
        }

        createAdj.mutate({
            sku: adjItemSku,
            adjustment: adjType === 'add' ? qty : -qty,
            // Send the canonical enum value the backend validates against (not the label).
            reason: adjReason,
            notes: adjNotes.trim() || undefined,
            warehouse_id: adjWarehouseId || undefined,
            unit_id: adjUnitId || undefined,
            adjustment_date: adjustmentDateParam(adjDate),
        }, {
            onSuccess: () => {
                toast.success('Adjustment recorded');
                setAdjQty('');
                setAdjReason('');
                setAdjNotes('');
                setShowAdjForm(false);
            },
            onError: async (e) => {
                const gate = approvalGateFromError(e);
                if (gate) {
                    toast.info(
                        gate.state === 'pending' || gate.state === 'not_submitted'
                            ? 'This adjustment is awaiting manager approval before it can post.'
                            : gate.state === 'rejected'
                                ? 'This adjustment was rejected by an approver and cannot post.'
                                : 'This adjustment exceeds the approval threshold — a request has been sent for sign-off. It will post once approved.',
                        { duration: 6000 },
                    );
                    setShowAdjForm(false);
                    return;
                }
                toast.error(await apiErrorMessage(e, 'Failed to record adjustment'));
            },
        });
    }

    function handleBreakdownSubmit(e: React.FormEvent) {
        e.preventDefault();
        const parentQty = parseDecimal(bdParentQty);
        const conversion = parseDecimal(bdConversion);
        if (!bdChildSku || isNaN(parentQty) || parentQty <= 0 || isNaN(conversion) || conversion <= 0) {
            toast.error('Fill in all required fields');
            return;
        }
        if (bdChildSku === item.sku) {
            toast.error('Child SKU must differ from the parent');
            return;
        }

        createBreakdown.mutate({
            parent_sku: item.sku,
            child_sku: bdChildSku,
            parent_quantity: parentQty,
            conversion_factor: conversion,
            warehouse_id: item.warehouse_id || undefined,
            notes: bdNotes.trim() || undefined,
        }, {
            onSuccess: () => {
                toast.success('Stock broken down');
                setBdChildSku('');
                setBdChildName('');
                setBdParentQty('');
                setBdConversion('');
                setBdNotes('');
                setShowBreakdownForm(false);
            },
            onError: async (e) => toast.error(await apiErrorMessage(e, 'Failed to break down stock')),
        });
    }

    return (
        <Sheet open onClose={onClose} width="md">
            <SheetHeader>
                <SheetTitle>{item.item_name}</SheetTitle>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close panel"
                    className="p-1 rounded-lg hover:bg-accent text-muted-foreground transition-colors"
                >
                    ✕
                </button>
            </SheetHeader>
            <SheetContent>
                {/* SKU + Warehouse */}
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                    <span className="font-mono">{item.sku}</span>
                    <span>•</span>
                    <span>{item.warehouse_name}</span>
                </div>

                {/* Status */}
                <div>
                    <Badge variant={status}>{stockLabel(item.available, item.reorder_point, item.type)}</Badge>
                </div>

                {/* Stats grid */}
                <div className="grid grid-cols-3 gap-3">
                    {[
                        { label: 'Available', value: item.available.toLocaleString(), color: item.available <= 0 ? 'text-destructive' : 'text-foreground' },
                        { label: 'Reserved', value: item.reserved.toLocaleString(), color: 'text-foreground' },
                        { label: 'Reorder At', value: item.reorder_point != null ? item.reorder_point.toLocaleString() : '—', color: 'text-foreground' },
                    ].map(({ label, value, color }) => (
                        <div key={label} className="rounded-xl bg-muted/40 p-3 text-center">
                            <p className={`text-xl font-bold tabular-nums ${color}`}>{value}</p>
                            <p className="text-xs text-muted-foreground mt-1">{label}</p>
                        </div>
                    ))}
                </div>

                {/* Adjust Stock toggle — gated by stock change permission AND the
                    stock_tracking subscription feature (matches the backend RequireFeature). */}
                {canAdjust && (
                <SubscriptionGate feature="stock_tracking">
                <div className="border-t border-border pt-4">
                    <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-semibold">Record Adjustment</h3>
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setShowAdjForm((p) => !p)}
                        >
                            {showAdjForm ? 'Cancel' : '+ Adjust'}
                        </Button>
                    </div>

                    {showAdjForm && (
                        <form onSubmit={handleAdjSubmit} className="space-y-3">
                            <div className="flex gap-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant={adjType === 'add' ? 'primary' : 'outline'}
                                    onClick={() => setAdjType('add')}
                                    className="flex-1"
                                >
                                    <Plus className="h-3 w-3 mr-1" /> Add
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant={adjType === 'remove' ? 'destructive' : 'outline'}
                                    onClick={() => setAdjType('remove')}
                                    className="flex-1"
                                >
                                    <Minus className="h-3 w-3 mr-1" /> Remove
                                </Button>
                            </div>

                            <ItemSearchInput
                                orgSlug={orgSlug}
                                value={adjItemName}
                                label="Item *"
                                placeholder="Search item..."
                                onSelect={(found) => {
                                    setAdjItemSku(found.sku);
                                    setAdjItemName(found.name);
                                    // Preselect the chosen item's unit of measure.
                                    setAdjUnitId(found.unit_id ?? '');
                                }}
                            />

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <label className="text-xs font-medium">Quantity *</label>
                                    <Input
                                        type="number"
                                        placeholder="0"
                                        min="0"
                                        step={DECIMAL_STEP}
                                        value={adjQty}
                                        onChange={(e) => setAdjQty(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <label className="text-xs font-medium">Unit</label>
                                    <select
                                        value={adjUnitId}
                                        onChange={(e) => setAdjUnitId(e.target.value)}
                                        className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none"
                                    >
                                        <option value="">{item.unit || 'Base unit'}</option>
                                        {units?.map((u) => (
                                            <option key={u.id} value={u.id}>
                                                {u.name}{u.abbreviation ? ` (${u.abbreviation})` : ''}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-xs font-medium">Warehouse *</label>
                                <CreatableSelect
                                    value={adjWarehouseId}
                                    onChange={setAdjWarehouseId}
                                    options={warehouseOptions.map((wh) => ({ id: wh.id, name: wh.name }))}
                                    placeholder="Select warehouse…"
                                    required
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-xs font-medium">Reason *</label>
                                <select
                                    value={adjReason}
                                    onChange={(e) => setAdjReason(e.target.value)}
                                    required
                                    className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none"
                                >
                                    <option value="">Select reason...</option>
                                    {REASON_OPTIONS.map((r) => (
                                        <option key={r.value} value={r.value}>{r.label}</option>
                                    ))}
                                </select>
                            </div>

                            <AdjustmentDateField value={adjDate} onChange={setAdjDate} className="space-y-1.5" />

                            {adjReason === 'other' && (
                                <textarea
                                    placeholder="Describe reason..."
                                    value={adjNotes}
                                    onChange={(e) => setAdjNotes(e.target.value)}
                                    rows={2}
                                    className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none resize-none"
                                />
                            )}

                            <Button type="submit" className="w-full" size="sm" disabled={createAdj.isPending}>
                                {createAdj.isPending ? 'Recording...' : `Record ${adjType === 'add' ? 'Addition' : 'Removal'}`}
                            </Button>
                        </form>
                    )}
                </div>
                </SubscriptionGate>
                )}

                {/* Breakdown — convert this bulk SKU (parent) into retail units of a child SKU.
                    Same gating as adjustments: stock change permission + stock_tracking feature
                    (mirrors the backend RequireFeature("stock_tracking") + PermStockChange). */}
                {canAdjust && (
                <SubscriptionGate feature="stock_tracking">
                <div className="border-t border-border pt-4">
                    <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-semibold">Break Down Stock</h3>
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setShowBreakdownForm((p) => !p)}
                        >
                            {showBreakdownForm ? 'Cancel' : <><Split className="h-3 w-3 mr-1" /> Breakdown</>}
                        </Button>
                    </div>

                    {showBreakdownForm && (
                        <form onSubmit={handleBreakdownSubmit} className="space-y-3">
                            <p className="text-xs text-muted-foreground">
                                Converts <span className="font-medium">{item.item_name}</span> (parent) into
                                retail units of a child item. Decrements this SKU and increments the child.
                            </p>

                            <ItemSearchInput
                                orgSlug={orgSlug}
                                value={bdChildName}
                                label="Child item *"
                                placeholder="Search child item..."
                                onSelect={(found) => {
                                    setBdChildSku(found.sku);
                                    setBdChildName(found.name);
                                }}
                            />

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <label className="text-xs font-medium">Parent quantity *</label>
                                    <Input
                                        type="number"
                                        placeholder="0"
                                        min="0"
                                        step={DECIMAL_STEP}
                                        value={bdParentQty}
                                        onChange={(e) => setBdParentQty(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <label className="text-xs font-medium">Units per parent *</label>
                                    <Input
                                        type="number"
                                        placeholder="e.g. 24"
                                        min="0"
                                        step={DECIMAL_STEP}
                                        value={bdConversion}
                                        onChange={(e) => setBdConversion(e.target.value)}
                                        required
                                    />
                                </div>
                            </div>

                            {parseFloat(bdParentQty) > 0 && parseFloat(bdConversion) > 0 && (
                                <p className="text-xs text-muted-foreground">
                                    Produces{' '}
                                    <span className="font-semibold text-foreground tabular-nums">
                                        {(parseFloat(bdParentQty) * parseFloat(bdConversion)).toLocaleString()}
                                    </span>{' '}
                                    child unit(s).
                                </p>
                            )}

                            <textarea
                                placeholder="Notes (optional)..."
                                value={bdNotes}
                                onChange={(e) => setBdNotes(e.target.value)}
                                rows={2}
                                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none resize-none"
                            />

                            <Button type="submit" className="w-full" size="sm" disabled={createBreakdown.isPending}>
                                {createBreakdown.isPending ? 'Processing...' : 'Break Down Stock'}
                            </Button>
                        </form>
                    )}
                </div>
                </SubscriptionGate>
                )}

                {/* Recent adjustments */}
                {onViewHistory && (
                    <div className="border-t border-border pt-4">
                        <Button variant="outline" size="sm" className="w-full" onClick={onViewHistory}>
                            <History className="h-4 w-4 mr-1.5" />Product stock history
                        </Button>
                    </div>
                )}

                {(itemAdj?.length ?? 0) > 0 && (
                    <div className="border-t border-border pt-4">
                        <h3 className="text-sm font-semibold mb-2">Recent Adjustments</h3>
                        <div className="space-y-1.5">
                            {itemAdj?.map((adj) => (
                                <div key={adj.id} className="flex items-center justify-between text-xs py-1.5 px-2 rounded-lg bg-muted/30">
                                    <span className="text-muted-foreground">{new Date(adj.adjusted_at ?? adj.created_at).toLocaleDateString()}</span>
                                    <span className="text-muted-foreground capitalize">{adj.reason}</span>
                                    <span className={`font-semibold tabular-nums ${adj.quantity_change > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'}`}>
                                        {adj.quantity_change > 0 ? '+' : ''}{adj.quantity_change}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </SheetContent>
        </Sheet>
    );
}

export default function StockPage() {
    const params = useParams();
    const orgSlug = params?.orgSlug as string;
    const router = useRouter();
    // The box updates on every key; `search` (the debounced term) drives the stock request.
    const searchBox = useDebouncedSearch();
    const search = searchBox.term;
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
    const [categoryId, setCategoryId] = useState('');
    const [typeFilter, setTypeFilter] = useState('');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);
    const [selectedItem, setSelectedItem] = useState<StockLevel | null>(null);
    const [drawerAction, setDrawerAction] = useState<'adjust' | 'breakdown' | undefined>(undefined);
    // Centralized per-item stock ledger modal (Go-Digital "Product stock history").
    const openHistory = (sku: string) => router.push(`/${orgSlug}/stock-history/${encodeURIComponent(sku)}`);
    const [exportOpen, setExportOpen] = useState(false);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [bulkAdjustItems, setBulkAdjustItems] = useState<BulkAdjustStockItem[] | null>(null);

    function openItem(item: StockLevel, action?: 'adjust' | 'breakdown') {
        setSelectedItem(item);
        setDrawerAction(action);
    }

    const { canAny } = usePermissions();
    const canAdjust = canAny([P.STOCK_CHANGE, P.STOCK_MANAGE]);
    // Marking / restoring End-of-Life mirrors the backend guard (inventory.items.delete).
    const canManageEOL = canAny([P.CATALOG_DELETE, P.CATALOG_MANAGE]);

    // Top-level view: live stock levels vs the End-of-Life tab (items awaiting purge/restore).
    const [tab, setTab] = useState<'levels' | 'eol'>('levels');

    // End-of-Life listing: the items endpoint with status=eol. Search (name, SKU, barcode) and
    // paging run server-side so the tab stays fast however many items are retired.
    // The request waits for a pause in typing (debounced term), not for every key.
    const eolSearchBox = useDebouncedSearch();
    const eolSearchTerm = eolSearchBox.term;
    const [eolPage, setEolPage] = useState(1);
    const [eolPageSize, setEolPageSize] = useState(25);
    useResetPageOnChange(setEolPage, [eolSearchTerm, eolPageSize]);
    const { data: eolItems, isLoading: eolLoading, isFetching: eolFetching } = useItems(orgSlug, {
        status: 'eol',
        page: eolPage,
        limit: eolPageSize,
        ...(eolSearchTerm ? { search: eolSearchTerm } : {}),
    });
    const eolTotal = eolItems?.total ?? eolItems?.data.length ?? 0;
    // The tab badge counts every EOL item, not just the current search's matches.
    const { data: eolAll } = useItems(orgSlug, { status: 'eol', page: 1, limit: 1 });
    const eolCount = eolAll?.total ?? 0;

    const markEOL = useMarkItemEOL(orgSlug);
    const restoreEOL = useRestoreItemEOL(orgSlug);
    // Pending confirm target: mark hides the item everywhere; restore un-marks it.
    const [eolConfirm, setEolConfirm] = useState<{ sku: string; name: string; action: 'mark' | 'restore' } | null>(null);

    function runEOLConfirm() {
        if (!eolConfirm) return;
        const { sku, name, action } = eolConfirm;
        const mut = action === 'mark' ? markEOL : restoreEOL;
        mut.mutate(sku, {
            onSuccess: () => {
                toast.success(action === 'mark' ? `${name} marked End-of-Life` : `${name} restored`);
                setEolConfirm(null);
            },
            onError: async (e) => toast.error(await apiErrorMessage(e, 'Action failed')),
        });
    }

    const { data: categories } = useCategories(orgSlug);

    // Search, category, type, the status tab and paging all run on the server; one page comes
    // back with the low / out / below-zero counts for the whole scope (for the banners).
    const listParams: StockListParams = {
        search: search || undefined,
        category_id: categoryId || undefined,
        type: typeFilter || undefined,
        ...(statusFilter === 'low' ? { low_stock: true } : {}),
        ...(statusFilter === 'out' ? { out_of_stock: true } : {}),
        // Below zero: sold or issued before the goods were received; settles when the purchase lands.
        ...(statusFilter === 'negative' ? { negative: true } : {}),
    };
    const { data: stockPage, isLoading, isError, refetch, isFetching } = useStockPage(orgSlug, listParams, page, pageSize);

    const lowStockCount = stockPage?.counts.low ?? 0;
    const outOfStockCount = stockPage?.counts.out ?? 0;
    const negativeCount = stockPage?.counts.negative ?? 0;

    const paginatedItems = stockPage?.data ?? [];
    const totalMatching = stockPage?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalMatching / pageSize));

    // Bulk stock adjustment — the same shared dialog the Products and Adjustments pages open.
    const stockBulkActions: BulkAction[] = canAdjust ? [
        {
            key: 'bulk_adjust', label: 'Adjust stock',
            onClick: (ids) => {
                const targets = paginatedItems.filter((s) => ids.includes(s.id));
                setBulkAdjustItems(targets.map((s) => ({ sku: s.sku, name: s.item_name })));
            },
        },
    ] : [];

    useResetPageOnChange(setPage, [search, statusFilter, categoryId, typeFilter, pageSize]);

    const stockColumns = buildStockColumns({
        canAdjust,
        canManageEOL,
        onHistory: (item) => openHistory(item.sku),
        onAdjust: (item) => openItem(item, 'adjust'),
        onBreakdown: (item) => openItem(item, 'breakdown'),
        onMarkEOL: (item) => setEolConfirm({ sku: item.sku, name: item.item_name, action: 'mark' }),
    });

    const eolColumns = useMemo(
        () => buildEOLColumns({
            canManageEOL,
            onRestore: (it) => setEolConfirm({ sku: it.sku, name: it.name, action: 'restore' }),
        }),
        [canManageEOL, setEolConfirm],
    );

    return (
        <div className="p-6 space-y-6">
            <RecipeHealthBanner orgSlug={orgSlug} />
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">Stock Levels</h1>
                    <p className="text-muted-foreground mt-1">Real-time stock availability across all warehouses</p>
                </div>
                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={isFetching}
                        onClick={() => refetch()}
                        title="Refresh — pulls in a sale/adjustment made elsewhere if the live update hasn't shown up yet"
                    >
                        <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setExportOpen(true)} title="Export stock levels as PDF or CSV">
                        <FileSpreadsheet className="h-4 w-4 mr-1.5" />Export
                    </Button>
                </div>
            </div>

            {/* View tabs (capsule) — live stock vs the End-of-Life holding area. */}
            <div className="flex items-center gap-1 rounded-lg border border-border p-0.5 bg-muted/30 w-fit">
                {([['levels', 'Stock Levels'], ['eol', 'End of Life']] as const).map(([key, label]) => (
                    <button
                        key={key}
                        onClick={() => setTab(key)}
                        className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                            tab === key ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                        {label}{key === 'eol' && eolCount > 0 ? ` (${eolCount})` : ''}
                    </button>
                ))}
            </div>

            {tab === 'levels' && (<>
            {(lowStockCount > 0 || outOfStockCount > 0 || negativeCount > 0) && (
                <div className="flex flex-wrap gap-3">
                    {negativeCount > 0 && (
                        <button
                            type="button"
                            onClick={() => setStatusFilter((p) => (p === 'negative' ? 'all' : 'negative'))}
                            title="Sold or issued before the goods were received. Receive the purchase (or correct the count) to clear."
                            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/10 border text-rose-700 dark:text-rose-400 transition-colors hover:bg-rose-500/20 ${statusFilter === 'negative' ? 'border-rose-500 ring-1 ring-rose-500/40' : 'border-rose-500/20'}`}
                        >
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span className="text-sm font-medium">{negativeCount} item{negativeCount > 1 ? 's' : ''} below zero</span>
                        </button>
                    )}
                    {outOfStockCount > 0 && (
                        <button
                            type="button"
                            onClick={() => setStatusFilter((p) => (p === 'out' ? 'all' : 'out'))}
                            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 border text-red-600 dark:text-red-400 transition-colors hover:bg-red-500/20 ${statusFilter === 'out' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-red-500/20'}`}
                        >
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span className="text-sm font-medium">{outOfStockCount} item{outOfStockCount > 1 ? 's' : ''} out of stock</span>
                        </button>
                    )}
                    {lowStockCount > 0 && (
                        <button
                            type="button"
                            onClick={() => setStatusFilter((p) => (p === 'low' ? 'all' : 'low'))}
                            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl bg-yellow-500/10 border text-yellow-600 dark:text-yellow-400 transition-colors hover:bg-yellow-500/20 ${statusFilter === 'low' ? 'border-yellow-500 ring-1 ring-yellow-500/40' : 'border-yellow-500/20'}`}
                        >
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span className="text-sm font-medium">{lowStockCount} item{lowStockCount > 1 ? 's' : ''} below reorder point</span>
                        </button>
                    )}
                </div>
            )}

            <Card>
                <CardHeader>
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Search by item name, SKU, or warehouse..."
                                {...searchBox.inputProps}
                                className="pl-10"
                            />
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <div className="w-36">
                                <SearchableCombobox
                                    options={[
                                        { value: 'all', label: 'All status' },
                                        { value: 'low', label: 'Low stock' },
                                        { value: 'out', label: 'Out of stock' },
                                        { value: 'negative', label: 'Below zero' },
                                    ]}
                                    value={statusFilter}
                                    onChange={(v) => setStatusFilter((v || 'all') as StatusFilter)}
                                    clearable={false}
                                />
                            </div>
                            <div className="w-44">
                                <SearchableCombobox
                                    options={(categories ?? []).map((c) => ({ value: c.id, label: c.name }))}
                                    value={categoryId}
                                    onChange={(v) => setCategoryId(v)}
                                    placeholder="All categories"
                                    searchPlaceholder="Search categories…"
                                    emptyText="No matching categories"
                                />
                            </div>
                            <div className="w-40">
                                <SearchableCombobox
                                    options={STOCKABLE_TYPES.map((t) => ({ value: t, label: t.charAt(0) + t.slice(1).toLowerCase() }))}
                                    value={typeFilter}
                                    onChange={(v) => setTypeFilter(v)}
                                    placeholder="All types"
                                    searchPlaceholder="Search types…"
                                    emptyText="No matching types"
                                />
                            </div>
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="p-0">
                    <div className="px-2 pb-2">
                        <DataTable<StockLevel>
                            columns={stockColumns}
                            rows={paginatedItems}
                            rowKey={(item) => item.id}
                            loading={isLoading}
                            loadingRows={8}
                            error={isError}
                            onRetry={() => refetch()}
                            onRowClick={(item) => openItem(item)}
                            selectable={canAdjust}
                            selected={selected}
                            onSelectedChange={setSelected}
                            bulkActions={stockBulkActions}
                            rowClassName={(item) =>
                                item.available <= 0
                                    ? 'bg-red-500/5'
                                    : (item.reorder_point != null && item.available <= item.reorder_point)
                                        ? 'bg-yellow-500/5'
                                        : undefined
                            }
                            emptyState={
                                <>
                                    <BookOpen className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
                                    <p className="text-muted-foreground">No stock data available</p>
                                    <p className="text-xs text-muted-foreground/70 mt-1">Add items to warehouses to see stock levels here</p>
                                </>
                            }
                            storageKey="stock-levels-col-prefs"
                            page={page}
                            totalPages={totalPages}
                            onPageChange={setPage}
                            total={totalMatching}
                            pageSize={pageSize}
                            onPageSizeChange={setPageSize}
                        />
                    </div>
                </CardContent>
            </Card>
            </>)}

            {tab === 'eol' && (
                <Card>
                    <CardHeader>
                        <div>
                            <h2 className="text-sm font-semibold">End of Life</h2>
                            <p className="text-xs text-muted-foreground mt-1">
                                Items marked End-of-Life at this outlet are hidden from the POS, catalog and ordering, and
                                permanently deleted {EOL_RETENTION_DAYS} days later unless you restore them. An item with stock
                                or purchase history is kept hidden instead of deleted, so its records stay intact.
                            </p>
                        </div>
                    </CardHeader>
                    <CardContent className="p-0">
                        <div className="px-4 pb-3">
                            <div className="relative max-w-md">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                    placeholder="Search End-of-Life items by name, SKU or barcode..."
                                    {...eolSearchBox.inputProps}
                                    className="pl-9"
                                    aria-label="Search End-of-Life items"
                                />
                            </div>
                        </div>
                        <div className="px-2 pb-2">
                            <DataTable<Item>
                                columns={eolColumns}
                                rows={eolItems?.data ?? []}
                                rowKey={(it) => it.id}
                                loading={eolLoading || (eolFetching && !eolItems?.data.length)}
                                loadingRows={8}
                                page={eolPage}
                                totalPages={Math.max(1, Math.ceil(eolTotal / eolPageSize))}
                                onPageChange={setEolPage}
                                total={eolTotal}
                                pageSize={eolPageSize}
                                onPageSizeChange={setEolPageSize}
                                emptyState={
                                    eolSearchTerm ? (
                                        <>
                                            <Search className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
                                            <p className="text-muted-foreground">No End-of-Life items match &quot;{eolSearchTerm}&quot;</p>
                                        </>
                                    ) : (
                                        <>
                                            <BookOpen className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
                                            <p className="text-muted-foreground">No End-of-Life items</p>
                                            <p className="text-xs text-muted-foreground/70 mt-1">Mark an out-of-stock item End-of-Life to move it here</p>
                                        </>
                                    )
                                }
                                storageKey="stock-eol-col-prefs"
                            />
                        </div>
                    </CardContent>
                </Card>
            )}

            <ConfirmDialog
                open={!!eolConfirm}
                variant={eolConfirm?.action === 'mark' ? 'danger' : 'info'}
                title={eolConfirm?.action === 'mark' ? 'Mark End-of-Life?' : 'Restore item?'}
                description={
                    eolConfirm?.action === 'mark'
                        ? `"${eolConfirm?.name}" will be hidden from the POS, catalog and ordering, and permanently deleted after ${EOL_RETENTION_DAYS} days if it has no stock or purchase history (an item with history stays hidden instead). You can restore it before then from the End of Life tab.`
                        : `"${eolConfirm?.name}" will be re-activated and reappear in the catalog and POS.`
                }
                confirmLabel={eolConfirm?.action === 'mark' ? 'Mark End-of-Life' : 'Restore'}
                onConfirm={runEOLConfirm}
                onCancel={() => setEolConfirm(null)}
            />

            {selectedItem && (
                <StockDrawer
                    key={`${selectedItem.id}-${drawerAction ?? 'view'}`}
                    item={selectedItem}
                    orgSlug={orgSlug}
                    onClose={() => { setSelectedItem(null); setDrawerAction(undefined); }}
                    canAdjust={canAdjust}
                    initialAction={drawerAction}
                    onViewHistory={() => openHistory(selectedItem.sku)}
                />
            )}

            {/* Branded PDF/CSV export */}
            {exportOpen && (
                <StockExportDialog
                    orgSlug={orgSlug}
                    initial={{
                        ...(search ? { search } : {}),
                        ...(categoryId ? { category_id: categoryId } : {}),
                        ...(typeFilter ? { type: typeFilter } : {}),
                        ...(statusFilter === 'low' ? { low_stock: true } : {}),
                        ...(statusFilter === 'out' ? { out_of_stock: true } : {}),
                        ...(statusFilter === 'negative' ? { negative: true } : {}),
                    }}
                    onClose={() => setExportOpen(false)}
                />
            )}

            {/* Bulk stock adjustment — the same shared dialog the Products and Adjustments
                pages open. */}
            {bulkAdjustItems && bulkAdjustItems.length > 0 && (
                <BulkAdjustStockDialog
                    orgSlug={orgSlug}
                    items={bulkAdjustItems}
                    onClose={() => setBulkAdjustItems(null)}
                    onDone={() => { setSelected(new Set()); refetch(); }}
                />
            )}
        </div>
    );
}
