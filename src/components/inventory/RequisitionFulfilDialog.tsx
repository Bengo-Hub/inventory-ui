'use client';

import { Badge, Button, Card, CardContent, CardHeader, Input } from '@/components/ui/base';
import { ActiveWarehousePicker } from '@/components/inventory/ActiveWarehousePicker';
import { CreatableSelect } from '@/components/inventory/CreatableSelect';
import { useActiveWarehouse } from '@/hooks/useActiveWarehouse';
import { useConvertRequisitionToPO, useIssueRequisition, useProjectOptions, useRequisition } from '@/hooks/useRequisitions';
import { useSuppliers, useSupplierSearch } from '@/hooks/useSuppliers';
import { apiErrorMessage } from '@/lib/api/error-message';
import { type IssueLineResult, type Requisition } from '@/lib/api/requisitions';
import { issueSummary, lineName, lineQuantity, type FulfilMode } from '@/lib/requisition-fulfilment';
import { supplierOption } from '@/lib/supplier-balance';
import { X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

interface Props {
    orgSlug: string;
    requisition: Requisition;
    mode: FulfilMode;
    onClose: () => void;
}

/**
 * Meets the open lines of an approved requisition: issue them from a warehouse, or order them from
 * a supplier. Lines already issued or ordered are shown and left alone. After a partial issue the
 * dialog stays open with the reason next to each line that is short, so the rest can be taken from
 * another warehouse or ordered.
 */
export function RequisitionFulfilDialog({ orgSlug, requisition, mode, onClose }: Props) {
    const { data: full, isLoading, isError } = useRequisition(orgSlug, requisition.id);
    const issue = useIssueRequisition(orgSlug);
    const order = useConvertRequisitionToPO(orgSlug);
    const warehouse = useActiveWarehouse(orgSlug);
    const { data: suppliers } = useSuppliers(orgSlug);
    const searchSuppliers = useSupplierSearch(orgSlug);
    const { data: projects } = useProjectOptions(orgSlug, !!requisition.project_id);
    const projectName = projects?.find((p) => p.id === requisition.project_id)?.name;
    const [supplierId, setSupplierId] = useState('');
    const [notes, setNotes] = useState('');
    const [results, setResults] = useState<Record<string, IssueLineResult>>({});

    const isIssue = mode === 'issue';
    const isService = requisition.request_type === 'service';
    const lines = full?.lines ?? [];
    const hasOpenLine = lines.some((l) => !l.fulfilment);
    const busy = issue.isPending || order.isPending;
    const ready = hasOpenLine && (isService || (!!warehouse.warehouseId && (isIssue || !!supplierId)));

    async function submit(e: React.FormEvent) {
        e.preventDefault();
        if (!ready || busy) return;
        try {
            if (isIssue) {
                const res = await issue.mutateAsync({
                    id: requisition.id,
                    data: { warehouse_id: warehouse.warehouseId, notes: notes.trim() || undefined },
                });
                const summary = issueSummary(res);
                if (summary.ok) {
                    toast.success(summary.message);
                    onClose();
                    return;
                }
                toast.warning(summary.message);
                setResults(Object.fromEntries(res.lines.map((l) => [l.line_id, l])));
                return;
            }
            const res = await order.mutateAsync({
                id: requisition.id,
                data: isService ? {} : { supplier_id: supplierId, warehouse_id: warehouse.warehouseId },
            });
            toast.success(res.po_number ? `Purchase order ${res.po_number} created` : 'Service delivery recorded');
            if (res.lines_left) toast.warning(`${res.lines_left} line(s) have no catalogue item and were not ordered`);
            onClose();
        } catch (err) {
            toast.error(await apiErrorMessage(err, isIssue ? 'Could not issue the goods' : 'Could not create the order'));
        }
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={busy ? undefined : onClose} />
            <div className="relative z-50 w-full max-w-xl mx-4 max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="fulfil-title">
                <Card>
                    <CardHeader>
                        <div className="flex items-center justify-between">
                            <h2 id="fulfil-title" className="text-lg font-semibold">
                                {isIssue ? 'Issue from stock' : 'Order from a supplier'} · {requisition.reference_number}
                            </h2>
                            <button type="button" aria-label="Close" onClick={onClose} disabled={busy} className="p-1 rounded-lg hover:bg-accent transition-colors">
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={submit} className="space-y-4">
                            {isLoading && <p className="text-sm text-muted-foreground">Loading lines…</p>}
                            {isError && <p className="text-sm text-destructive">The requisition could not be loaded.</p>}
                            <ul className="divide-y divide-border rounded-lg border border-border">
                                {lines.map((l) => {
                                    const problem = l.id && !l.fulfilment ? results[l.id]?.error : undefined;
                                    return (
                                        <li key={l.id} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                                            <span className="min-w-0">
                                                <span className="font-medium break-words">{lineName(l)}</span>
                                                {l.item_sku && <span className="text-muted-foreground"> · {l.item_sku}</span>}
                                                {problem && <span className="block text-xs text-destructive">{problem}</span>}
                                            </span>
                                            <span className="flex shrink-0 items-center gap-2">
                                                {l.fulfilment && <Badge variant={l.fulfilment === 'issued' ? 'success' : 'default'}>{l.fulfilment}</Badge>}
                                                <span className="tabular-nums">{lineQuantity(l)}</span>
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>

                            {isService ? (
                                <p className="text-sm text-muted-foreground">This records a service delivery for each open line. The cost goes to the provider named on the line.</p>
                            ) : (
                                <ActiveWarehousePicker active={warehouse} label={isIssue ? 'Take the goods from' : 'Deliver to'} required />
                            )}
                            {!isIssue && !isService && (
                                <div className="space-y-2">
                                    <label className="text-sm font-medium">Supplier *</label>
                                    <CreatableSelect
                                        value={supplierId}
                                        onChange={setSupplierId}
                                        options={(suppliers?.data ?? []).map(supplierOption)}
                                        onRemoteSearch={searchSuppliers}
                                        placeholder="Select a supplier…"
                                        required
                                    />
                                </div>
                            )}
                            {isIssue && (
                                <div className="space-y-2">
                                    <label className="text-sm font-medium" htmlFor="fulfil-notes">Note (optional)</label>
                                    <Input id="fulfil-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Who collected the goods?" />
                                    <p className="text-xs text-muted-foreground">
                                        {requisition.project_id
                                            ? `The cost of these goods goes to ${projectName ?? 'the project on this requisition'}.`
                                            : 'These goods are booked as used by the business. Use a transfer to move stock to another branch.'}
                                    </p>
                                </div>
                            )}

                            <div className="flex gap-3 pt-2">
                                <Button type="button" variant="outline" className="flex-1" onClick={onClose} disabled={busy}>Close</Button>
                                <Button type="submit" className="flex-1" disabled={!ready || busy}>
                                    {busy ? 'Saving…' : isIssue ? 'Issue goods' : isService ? 'Record service' : 'Create order'}
                                </Button>
                            </div>
                        </form>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
