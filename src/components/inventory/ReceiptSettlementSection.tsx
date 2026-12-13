'use client';

import { Button, Input } from '@/components/ui/base';
import { useSettlementAccounts } from '@/hooks/useGoodsReceipts';
import { useInventorySettings, useUpdateInventorySettings } from '@/hooks/useInventorySettings';
import { usePermissions } from '@/hooks/usePermissions';
import { useSubscription } from '@/hooks/use-subscription';
import type { GRNSettlementInput } from '@/lib/api/goods-receipts';
import { SETTLEMENT_METHODS, autoSettleOn, settlementNeedsReference, settlementPreview } from '@/lib/receipt-settlement';
import { DECIMAL_STEP, parseDecimal } from '@/lib/utils';
import { Wallet } from 'lucide-react';
import { useEffect, useMemo } from 'react';

/** One received line as it will be billed (order price, VAT included when charged on top). */
export interface SettlementLine {
    /** The PO line id (what paid_lines carries). */
    key: string;
    label: string;
    gross: number;
}

/** The dialog's "Settle now" state. unpaid holds the lines the user unticked (not paid yet). */
export interface SettleState {
    settle: boolean;
    accountId: string;
    method: string;
    reference: string;
    mode: 'lines' | 'amount';
    unpaid: Record<string, boolean>;
    amount: string;
}

export const initialSettleState = (): SettleState => ({
    settle: true, accountId: '', method: '', reference: '', mode: 'lines', unpaid: {}, amount: '',
});

/** Whether the tenant has turned on paying suppliers on receipt. */
export function useAutoSettleOn(org: string): boolean {
    const { data } = useInventorySettings(org);
    const { hasFeature } = useSubscription();
    // Fail closed: without the plan feature no settlement is sent (the server drops it anyway).
    return hasFeature(RECEIPT_AUTO_SETTLE_FEATURE) && !!data && autoSettleOn(data.settings?.receipt_settlement);
}

/** Plan feature for paying suppliers on receipt (subscriptions catalog). */
export const RECEIPT_AUTO_SETTLE_FEATURE = 'receipt_auto_settle';

/**
 * Turns the dialog state into the settlement sent with the receipt. Returns { error } when the
 * user still has something to fill in, and {} when nothing is being settled.
 */
export function settlementInputFrom(state: SettleState, lines: SettlementLine[], autoSettleOn: boolean): { input?: GRNSettlementInput; error?: string } {
    if (!autoSettleOn || !state.settle) return {};
    if (!state.accountId) return { error: 'Choose the account the supplier was paid from, or untick Settle now' };
    if (!state.method) return { error: 'Choose how the supplier was paid' };
    const reference = state.reference.trim();
    if (settlementNeedsReference(state.method) && !reference) return { error: 'Enter the M-PESA code or bank reference for this payment' };
    const base = { account_id: state.accountId, method: state.method, reference: reference || undefined };
    if (state.mode === 'amount') {
        const amount = parseDecimal(state.amount);
        if (!(amount > 0)) return { error: 'Enter the amount paid, or untick Settle now' };
        return { input: { ...base, amount } };
    }
    const paid = lines.filter((l) => !state.unpaid[l.key] && l.gross > 0).map((l) => l.key);
    if (paid.length === 0) return { error: 'Tick at least one line that was paid, or untick Settle now' };
    return { input: { ...base, paid_lines: paid } };
}

interface Props {
    org: string;
    lines: SettlementLine[];
    value: SettleState;
    onChange: (next: SettleState) => void;
}

const selectClass = 'w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none';
const money = (v: number) => v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * "Settle now" on the goods receipt dialog. While the tenant setting is off it suggests turning it
 * on (owner-level users can do it here). While on, it records the payment made at delivery and
 * always shows what will be settled before the receipt is saved.
 */
export function ReceiptSettlementSection({ org, lines, value, onChange }: Props) {
    const { data: settings } = useInventorySettings(org);
    const update = useUpdateInventorySettings(org);
    const { canAny } = usePermissions();
    const { hasFeature } = useSubscription();
    const inPlan = hasFeature(RECEIPT_AUTO_SETTLE_FEATURE);
    const canEnable = canAny(['inventory.settings.change', 'inventory.settings.manage']);
    const setting = settings?.settings?.receipt_settlement;
    const on = !!settings && autoSettleOn(setting);
    const { data: accountsResp, isLoading: accountsLoading, isError: accountsError } = useSettlementAccounts(org, on);
    const accounts = useMemo(() => accountsResp?.data ?? [], [accountsResp]);

    // Defaults: the tenant's account, else the first cash account (treasury lists cash first);
    // the tenant's method, else cash.
    useEffect(() => {
        if (!on) return;
        const next: Partial<SettleState> = {};
        if (!value.accountId && accounts.length > 0) {
            const preferred = accounts.find((a) => a.id === setting?.default_account_id);
            next.accountId = (preferred ?? accounts.find((a) => a.account_type === 'cash') ?? accounts[0]).id;
        }
        if (!value.method) next.method = setting?.default_method || 'cash';
        if (Object.keys(next).length > 0) onChange({ ...value, ...next });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [on, accounts, setting?.default_account_id, setting?.default_method]);

    const paidKeys = useMemo(() => new Set(lines.filter((l) => !value.unpaid[l.key]).map((l) => l.key)), [lines, value.unpaid]);
    const preview = useMemo(
        () => settlementPreview(lines.map((l) => ({ key: l.key, gross: l.gross })), value.mode, paidKeys, parseDecimal(value.amount)),
        [lines, value.mode, paidKeys, value.amount],
    );

    if (!settings || !inPlan) return null;

    if (!on) {
        return (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-primary/30 bg-primary/5 px-3 py-2.5 text-sm">
                <Wallet className="h-4 w-4 text-primary" />
                <span className="flex-1">
                    <span className="font-medium">Pay suppliers on receipt?</span>{' '}
                    <span className="text-muted-foreground">
                        {canEnable
                            ? 'Turn on auto-settle to record the payment here, and the supplier bill is paid when this receipt posts.'
                            : 'An owner can turn on auto-settle so the supplier bill is paid when the receipt posts.'}
                    </span>
                </span>
                {canEnable && (
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={update.isPending}
                        onClick={() => update.mutate({ settings: { receipt_settlement: { ...(setting ?? {}), auto_settle_on_receipt: true } } })}
                    >
                        {update.isPending ? 'Turning on…' : 'Turn on auto-settle'}
                    </Button>
                )}
            </div>
        );
    }

    const set = (patch: Partial<SettleState>) => onChange({ ...value, ...patch });
    const needsRef = settlementNeedsReference(value.method);
    const account = accounts.find((a) => a.id === value.accountId);
    const methodLabel = SETTLEMENT_METHODS.find((m) => m.value === value.method)?.label ?? value.method;

    return (
        <div className={`rounded-lg border-2 p-3 space-y-3 ${value.settle ? 'border-primary/50 bg-primary/5' : 'border-dashed border-border'}`}>
            <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <input type="checkbox" checked={value.settle} onChange={(e) => set({ settle: e.target.checked })} />
                <Wallet className="h-4 w-4 text-primary" />
                Settle now
                <span className="font-normal text-muted-foreground">· the supplier was paid on delivery</span>
            </label>

            {value.settle && (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="space-y-1">
                            <label className="text-[11px] font-medium text-muted-foreground">Paid from *</label>
                            <select className={selectClass} value={value.accountId} onChange={(e) => set({ accountId: e.target.value })}>
                                <option value="">{accountsLoading ? 'Loading accounts…' : 'Choose an account'}</option>
                                {accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.account_name}{a.account_type === 'cash' ? ' (cash)' : a.account_type === 'mobile_money' ? ' (mobile money)' : a.bank_name ? ` (${a.bank_name})` : ' (bank)'}
                                    </option>
                                ))}
                            </select>
                            {accountsError && <p className="text-[11px] text-destructive">Could not load the payment accounts from treasury.</p>}
                            {!accountsLoading && !accountsError && accounts.length === 0 && (
                                <p className="text-[11px] text-amber-600">No cash, bank or mobile money account in treasury yet. Add one under Treasury, Accounts.</p>
                            )}
                        </div>
                        <div className="space-y-1">
                            <label className="text-[11px] font-medium text-muted-foreground">Method *</label>
                            <select className={selectClass} value={value.method} onChange={(e) => set({ method: e.target.value })}>
                                {SETTLEMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                            </select>
                        </div>
                        <div className="space-y-1">
                            <label className="text-[11px] font-medium text-muted-foreground">
                                Reference{needsRef ? ' *' : ' (optional)'}
                            </label>
                            <Input
                                type="text"
                                placeholder={value.method === 'mpesa_manual' ? 'M-PESA code, e.g. TL2XQ8ABCD' : needsRef ? 'Bank reference' : 'Optional'}
                                value={value.reference}
                                onChange={(e) => set({ reference: e.target.value.toUpperCase() })}
                            />
                            {needsRef && <p className="text-[11px] text-muted-foreground">Each code pays once; treasury refuses one already used.</p>}
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-4 text-xs">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                            <input type="radio" name="settle-mode" checked={value.mode === 'lines'} onChange={() => set({ mode: 'lines' })} />
                            Tick the lines paid
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                            <input type="radio" name="settle-mode" checked={value.mode === 'amount'} onChange={() => set({ mode: 'amount' })} />
                            Enter the amount paid
                        </label>
                    </div>

                    {value.mode === 'amount' && (
                        <div className="grid grid-cols-12 gap-2 items-center">
                            <label className="col-span-5 text-[11px] font-medium text-muted-foreground">Amount paid (spread over the lines by cost)</label>
                            <Input className="col-span-3" type="number" min="0" step={DECIMAL_STEP} value={value.amount} placeholder={money(preview.total)} onChange={(e) => set({ amount: e.target.value })} />
                        </div>
                    )}

                    <div className="rounded-lg border border-border bg-background divide-y divide-border text-xs">
                        {lines.map((l, i) => (
                            <div key={l.key} className="flex items-center gap-2 px-2.5 py-1.5">
                                {value.mode === 'lines' ? (
                                    <input
                                        type="checkbox"
                                        checked={!value.unpaid[l.key]}
                                        onChange={(e) => set({ unpaid: { ...value.unpaid, [l.key]: !e.target.checked } })}
                                        aria-label={`Paid: ${l.label}`}
                                    />
                                ) : <span className="w-3.25" />}
                                <span className="flex-1 truncate">{l.label}</span>
                                <span className="tabular-nums text-muted-foreground">{money(l.gross)}</span>
                                <span className="w-24 text-right tabular-nums font-medium">{money(preview.perLine[i] ?? 0)}</span>
                            </div>
                        ))}
                        {lines.length === 0 && <p className="px-2.5 py-2 text-muted-foreground">Nothing received yet.</p>}
                    </div>

                    <p className="text-xs">
                        <span className="font-semibold">Will be settled: {money(preview.paid)}</span>
                        {' '}of {money(preview.total)}
                        {account ? ` from ${account.account_name}` : ''} by {methodLabel}
                        {value.reference.trim() ? ` (ref ${value.reference.trim()})` : ''}.
                        {preview.remaining > 0 ? ` ${money(preview.remaining)} stays open on the supplier bill.` : ' The supplier bill is paid in full.'}
                        <span className="block text-muted-foreground">
                            Paid when the receipt posts, at the order price (VAT included where charged). A bill held for review is not paid.
                        </span>
                    </p>
                </>
            )}
        </div>
    );
}
