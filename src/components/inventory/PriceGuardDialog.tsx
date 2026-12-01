'use client';

import { Button, Input } from '@/components/ui/base';
import type { PriceGuardResponse } from '@/lib/price-guard';
import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';

interface Props {
    guard: PriceGuardResponse | null;
    /** Called with the reason when the user confirms unusual prices (409 only). */
    onConfirm: (reason: string) => void;
    onClose: () => void;
}

/**
 * Shows the purchase price guard's answer. A refusal (422) lists what to fix and only closes;
 * a confirmation (409) asks for a reason and resends.
 */
export function PriceGuardDialog({ guard, onConfirm, onClose }: Props) {
    const [reason, setReason] = useState('');
    if (!guard) return null;
    const refused = guard.code === 'PRICE_GUARD_REFUSED';

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative z-[60] w-full max-w-lg mx-4 rounded-xl border border-border bg-card shadow-lg p-6 space-y-4">
                <div className="flex items-center gap-2">
                    <AlertTriangle className={refused ? 'h-5 w-5 text-destructive' : 'h-5 w-5 text-yellow-600'} />
                    <h2 className="text-lg font-semibold">{refused ? 'Check these lines' : 'Unusual prices'}</h2>
                </div>
                <p className="text-sm text-muted-foreground">
                    {refused
                        ? 'These lines look like a unit or price entry mistake, so they were not saved. Fix them and try again.'
                        : 'These prices are far from what the items cost now. Check the unit and the price before you continue.'}
                </p>
                <ul className="space-y-2 max-h-64 overflow-y-auto">
                    {guard.issues.map((i) => (
                        <li key={`${i.line}-${i.item_id}`} className="rounded-lg border border-border p-3 text-sm">
                            <p className="font-medium">
                                Line {i.line}: {i.name || i.sku || i.item_id}
                            </p>
                            <p className="text-muted-foreground">{i.message}</p>
                            {i.stock_units_per_order_unit && i.stock_units_per_order_unit !== 1 && i.order_unit && i.stock_unit && (
                                <p className="text-xs text-muted-foreground mt-1">
                                    1 {i.order_unit} = {i.stock_units_per_order_unit} {i.stock_unit}
                                </p>
                            )}
                        </li>
                    ))}
                </ul>
                {!refused && (
                    <div className="space-y-1">
                        <label className="text-xs font-medium" htmlFor="price-guard-reason">
                            Reason (kept on the record)
                        </label>
                        <Input
                            id="price-guard-reason"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="e.g. supplier raised prices this week"
                        />
                    </div>
                )}
                <div className="flex gap-3 pt-2">
                    <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
                        {refused ? 'Fix lines' : 'Go back'}
                    </Button>
                    {!refused && (
                        <Button
                            type="button"
                            className="flex-1"
                            disabled={reason.trim() === ''}
                            onClick={() => onConfirm(reason.trim())}
                        >
                            Save anyway
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
}
