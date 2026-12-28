'use client';

import { Button, Card, CardContent, CardHeader } from '@/components/ui/base';
import { ReportLocationPicker, useReportLocation } from '@/components/reports/report-location-scope';
import { useReorderSuggestions } from '@/hooks/useReports';
import { useWarehouses } from '@/hooks/useWarehouses';
import type { ReorderPolicy, ReorderSuggestion } from '@/lib/api/reports';
import { DataTable } from '@bengo-hub/shared-ui-lib/data-table';
import { buildReorderColumns } from './reorder-columns';
import { AlertTriangle, ArrowLeft, PackagePlus, RefreshCw, Timer, Truck } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { groupBySupplier, MAX_PREFILL_LINES, savePOPrefill } from '@/lib/po-prefill';

// ReorderPage lists what to order per location from how fast each item sells: enough to last the
// supplier's lead time plus the cover days, less what is in stock and already on sent purchase
// orders. Items with no recent sales appear when they sit at or below their reorder level. The
// tenant's reorder setting supplies the defaults; the fields below change them for this look only.
export default function ReorderPage() {
    const params = useParams();
    const org = params?.orgSlug as string;
    const { scope, scopeName, picker } = useReportLocation(org);
    const [policy, setPolicy] = useState<Partial<ReorderPolicy>>({});
    const { data, isLoading, isError, refetch, isFetching } = useReorderSuggestions(org, scope, policy);
    const { data: warehouses } = useWarehouses(org);

    const names = useMemo(() => {
        const m = new Map<string, string>();
        for (const w of warehouses ?? []) m.set(w.id, w.name);
        return m;
    }, [warehouses]);
    const columns = useMemo(() => buildReorderColumns((id) => names.get(id) ?? '—'), [names]);

    const router = useRouter();
    const rows = data?.suggestions ?? [];

    // A purchase order goes to one location and one supplier, so the button needs a location picked
    // and takes the suggestions of one preferred supplier at a time.
    const wh = scope?.warehouseId;
    const groups = useMemo(
        () => (wh ? groupBySupplier((data?.suggestions ?? []).filter((s) => s.warehouse_id === wh)) : []),
        [data?.suggestions, wh],
    );
    const [supplierId, setSupplierId] = useState('');
    const group = groups.find((g) => g.supplierId === supplierId) ?? groups[0];
    function startOrder() {
        if (!wh || !group) return;
        savePOPrefill({
            warehouseId: wh,
            supplierId: group.supplierId || undefined,
            lines: group.rows.map((s) => ({ itemId: s.item_id, sku: s.sku, quantity: s.suggested_quantity })),
        });
        router.push(`/${org}/purchase-orders`);
    }
    const urgent = rows.filter((s) => s.days_of_cover != null && s.days_of_cover < (data?.policy.lead_time_days ?? 0)).length;
    const effective = data?.policy;

    const field = (key: keyof ReorderPolicy, label: string, min: number, max: number) => (
        <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">{label}</span>
            <input
                type="number"
                min={min}
                max={max}
                inputMode="numeric"
                className="w-20 rounded-md border border-border bg-card px-2 py-1 tabular-nums"
                placeholder={effective ? String(effective[key]) : ''}
                value={policy[key] ?? ''}
                onChange={(e) => {
                    const n = e.target.value === '' ? undefined : Number(e.target.value);
                    setPolicy((p) => ({ ...p, [key]: n != null && Number.isInteger(n) && n >= min && n <= max ? n : undefined }));
                }}
            />
            <span className="text-muted-foreground">days</span>
        </label>
    );

    const kpis = [
        { label: 'Items to order', value: String(rows.length), icon: PackagePlus },
        { label: 'Run out before delivery', value: String(urgent), icon: AlertTriangle },
        { label: 'Supplier lead time', value: effective ? `${effective.lead_time_days} days` : '…', icon: Truck },
        { label: 'Order covers', value: effective ? `${effective.cover_days} days` : '…', icon: Timer },
    ];

    return (
        <div className="p-6 space-y-6">
            <div className="flex flex-wrap items-center gap-4">
                <Link href={`/${org}/stock`}>
                    <Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4 mr-2" />Stock</Button>
                </Link>
                <div className="flex-1">
                    <h1 className="text-2xl font-bold tracking-tight">Reorder Suggestions</h1>
                    <p className="text-muted-foreground text-sm">
                        What to order, from how fast each item sells
                        {scopeName && (
                            <> &middot; <span className="font-medium text-foreground">{scopeName}</span></>
                        )}
                    </p>
                </div>
                <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
                    <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
                </Button>
                {groups.length > 1 && group && (
                    <label className="flex items-center gap-2 text-sm">
                        <span className="text-muted-foreground">Order from</span>
                        <select
                            className="max-w-56 rounded-md border border-border bg-card px-2 py-1.5"
                            value={group.supplierId}
                            onChange={(e) => setSupplierId(e.target.value)}
                        >
                            {groups.map((g) => (
                                <option key={g.supplierId} value={g.supplierId}>{g.name} ({g.rows.length})</option>
                            ))}
                        </select>
                    </label>
                )}
                <Button
                    size="sm"
                    disabled={!group}
                    title={
                        !wh ? 'Pick a location first: an order goes to one location'
                            : group && group.rows.length > MAX_PREFILL_LINES ? `One order takes the ${MAX_PREFILL_LINES} most urgent items`
                                : undefined
                    }
                    onClick={startOrder}
                >
                    <PackagePlus className="h-4 w-4 mr-2" />Create purchase order
                </Button>
            </div>

            <ReportLocationPicker {...picker} noun="stock to reorder" />

            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-muted/30 px-4 py-3">
                {field('lookback_days', 'Sales over the last', 7, 365)}
                {field('lead_time_days', 'Supplier delivers in', 0, 180)}
                {field('cover_days', 'Order to last', 1, 365)}
                {Object.values(policy).some((v) => v != null) && (
                    <Button variant="ghost" size="sm" onClick={() => setPolicy({})}>Use my defaults</Button>
                )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {kpis.map((k) => (
                    <Card key={k.label}>
                        <CardContent className="p-5">
                            <div className="flex items-center justify-between">
                                <p className="text-sm text-muted-foreground">{k.label}</p>
                                <k.icon className="h-4 w-4 text-muted-foreground" />
                            </div>
                            <p className="text-2xl font-bold mt-2 tabular-nums">{isLoading ? '…' : k.value}</p>
                        </CardContent>
                    </Card>
                ))}
            </div>

            <Card>
                <CardHeader><h2 className="text-lg font-semibold">Most urgent first</h2></CardHeader>
                <CardContent className="p-0">
                    <div className="px-2 pb-2">
                        <DataTable<ReorderSuggestion>
                            columns={columns}
                            rows={rows}
                            rowKey={(s) => `${s.item_id}:${s.warehouse_id}`}
                            loading={isLoading}
                            loadingRows={8}
                            error={isError}
                            onRetry={() => refetch()}
                            emptyText="Nothing to order: stock on hand and on order covers the lead time and cover days."
                        />
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
