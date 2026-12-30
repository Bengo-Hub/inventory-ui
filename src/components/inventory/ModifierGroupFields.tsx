'use client';

import { Button, Input } from '@/components/ui/base';
import { InfoHint } from '@/components/ui/info-hint';
import { ItemSearchInput, type ItemResult } from '@/components/inventory/ItemSearchInput';
import { useUnits } from '@/hooks/useUnits';
import type { ModifierKind, ModifierSet } from '@/lib/api/modifiers';
import { emptyOption, groupFromSet, printedExample, REMOVAL, type GroupDraft, type OptionDraft } from '@/lib/modifier-draft';
import { normalizeUnit, unitDimension, unitOptionsForBase } from '@/lib/units/convert';
import { cn, DECIMAL_STEP } from '@/lib/utils';
import { Plus, Trash2 } from 'lucide-react';

interface Props {
    orgSlug: string;
    value: GroupDraft;
    onChange: (next: GroupDraft) => void;
    kinds: ModifierKind[];
    /** Ready-made groups offered as a start. Leave out while editing a saved group. */
    sets?: ModifierSet[];
}

/** Everything about one modifier group: what kind it is, its question, the rules and the options. */
export function ModifierGroupFields({ orgSlug, value, onChange, kinds, sets }: Props) {
    const { data: units } = useUnits(orgSlug);
    const kind = kinds.find((k) => k.code === value.kind);
    const removal = value.kind === REMOVAL;
    const example = kind ? printedExample(kind.line_prefix, value) : '';

    const set = (change: Partial<GroupDraft>) => onChange({ ...value, ...change });

    function setOption(idx: number, change: Partial<OptionDraft>) {
        set({ options: value.options.map((o, i) => (i === idx ? { ...o, ...change } : o)) });
    }

    // Only one option can be chosen beforehand when the customer picks one.
    function setDefault(idx: number, checked: boolean) {
        const single = Number(value.max_selections) <= 1;
        set({
            options: value.options.map((o, i) =>
                i === idx ? { ...o, is_default: checked } : single && checked ? { ...o, is_default: false } : o,
            ),
        });
    }

    // Linking an item fills in its name and price: 0 for a free accompaniment, else its menu
    // price. An ingredient kept in grams or millilitres asks for the amount, because one gram is
    // never what a portion takes.
    function linkItem(idx: number, item: ItemResult) {
        const unit = units?.find((u) => u.id === item.unit_id)?.abbreviation ?? '';
        const dimension = unitDimension(unit);
        const measured = item.type !== 'RECIPE' && (dimension === 'mass' || dimension === 'volume');
        setOption(idx, {
            name: value.options[idx].name.trim() || item.name,
            sku: item.sku,
            linked_name: item.name,
            price_adjustment: String(removal || item.non_billable ? 0 : (item.selling_price ?? 0)),
            deduction_qty: measured ? '' : '1',
            deduction_unit: measured ? normalizeUnit(unit) : '',
        });
    }

    return (
        <div className="space-y-4">
            {sets && sets.length > 0 && (
                <div className="space-y-2">
                    <p className="text-sm font-medium">Start from a ready-made group</p>
                    <div className="flex flex-wrap gap-2">
                        {sets.map((s) => (
                            <button
                                key={s.code}
                                type="button"
                                onClick={() => onChange(groupFromSet(s))}
                                className="rounded-full border border-border px-3 py-1 text-xs font-medium hover:border-primary hover:text-primary transition-colors"
                                title={s.options.map((o) => o.name).join(', ')}
                            >
                                {s.name}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <fieldset className="space-y-2">
                <legend className="text-sm font-medium">What kind of choice is this? *</legend>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {kinds.map((k) => (
                        <button
                            key={k.code}
                            type="button"
                            aria-pressed={k.code === value.kind}
                            onClick={() => set({ kind: k.code })}
                            className={cn(
                                'rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors',
                                k.code === value.kind
                                    ? 'border-primary bg-primary/5 text-primary'
                                    : 'border-border hover:border-primary/50',
                            )}
                        >
                            {k.label}
                        </button>
                    ))}
                </div>
                {kind?.help && <p className="text-xs text-muted-foreground">{kind.help}</p>}
            </fieldset>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_96px_96px] gap-3">
                <div className="space-y-1">
                    <label className="text-sm font-medium">Group name *</label>
                    <Input
                        placeholder="e.g. Choose your accompaniment"
                        value={value.name}
                        onChange={(e) => set({ name: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">The question shown at the till and in the online store.</p>
                </div>
                <div className="space-y-1">
                    <label className="text-sm font-medium">At least</label>
                    <Input type="number" min="0" value={value.min_selections} onChange={(e) => set({ min_selections: e.target.value })} />
                </div>
                <div className="space-y-1">
                    <label className="text-sm font-medium">At most</label>
                    <Input type="number" min="1" value={value.max_selections} onChange={(e) => set({ max_selections: e.target.value })} />
                </div>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={value.is_required} onChange={(e) => set({ is_required: e.target.checked })} className="rounded" />
                <span className="text-sm font-medium">Must be answered before the dish is added</span>
            </label>

            <div className="border-t border-border pt-4 space-y-2">
                <div className="flex items-center justify-between">
                    <p className="text-sm font-medium inline-flex items-center gap-1">
                        Options
                        <InfoHint title="Options and stock">
                            Link an item to move its stock when the option is chosen. A linked dish such as Chips takes the
                            ingredients of its own recipe. In a group for leaving things out, the linked ingredient of the
                            dish stays in stock. An option without a link only changes the price.
                        </InfoHint>
                    </p>
                    <Button type="button" variant="ghost" size="sm" onClick={() => set({ options: [...value.options, emptyOption()] })}>
                        <Plus className="h-3 w-3 mr-1" />
                        Add option
                    </Button>
                </div>
                {value.options.length === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-2">No options yet</p>
                )}
                {value.options.map((opt, idx) => (
                    <div key={opt.id ?? idx} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_88px_auto] gap-2 items-start p-2 rounded-lg border border-border/50">
                        <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Name *</label>
                            <Input
                                placeholder={removal ? 'e.g. Onions' : 'e.g. Kachumbari'}
                                value={opt.name}
                                onChange={(e) => setOption(idx, { name: e.target.value })}
                                className="h-9 text-sm"
                            />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">
                                {removal ? 'Ingredient that stays in stock' : 'Takes from stock'}
                            </label>
                            <ItemSearchInput
                                orgSlug={orgSlug}
                                value={opt.linked_name || opt.sku}
                                placeholder="Search item…"
                                fixedDropdown
                                allowCreate={false}
                                enableScan={false}
                                onSelect={(item) => linkItem(idx, item)}
                            />
                            {opt.sku && (
                                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    {!removal && (
                                        <>
                                            <Input
                                                type="number"
                                                min="0"
                                                step={DECIMAL_STEP}
                                                aria-label={`Amount of ${opt.linked_name || opt.sku}`}
                                                value={opt.deduction_qty}
                                                onChange={(e) => setOption(idx, { deduction_qty: e.target.value })}
                                                className="h-8 w-20 px-2 text-sm"
                                            />
                                            <UnitSelect value={opt.deduction_unit} onChange={(unit) => setOption(idx, { deduction_unit: unit })} />
                                        </>
                                    )}
                                    <span className="font-mono truncate">{opt.sku}</span>
                                    <button
                                        type="button"
                                        onClick={() => setOption(idx, { sku: '', linked_name: '', deduction_qty: '1', deduction_unit: '' })}
                                        className="hover:text-destructive"
                                    >
                                        Unlink
                                    </button>
                                </div>
                            )}
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs text-muted-foreground">Extra price</label>
                            <Input
                                type="number"
                                step={DECIMAL_STEP}
                                placeholder="0"
                                value={opt.price_adjustment}
                                onChange={(e) => setOption(idx, { price_adjustment: e.target.value })}
                                className="h-9 text-sm"
                            />
                        </div>
                        <div className="flex items-center gap-2 sm:pt-6">
                            <label className="flex items-center gap-1 cursor-pointer" title="Chosen already when the dish opens">
                                <input type="checkbox" checked={opt.is_default} onChange={(e) => setDefault(idx, e.target.checked)} className="rounded" />
                                <span className="text-xs text-muted-foreground">Default</span>
                            </label>
                            <button
                                type="button"
                                aria-label={`Remove ${opt.name || 'option'}`}
                                onClick={() => set({ options: value.options.filter((_, i) => i !== idx) })}
                                className="p-1 rounded hover:bg-destructive/10 text-destructive"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    </div>
                ))}
                {example && (
                    <p className="text-xs text-muted-foreground">
                        On the docket and the bill: <span className="font-medium text-foreground">{example}</span>
                    </p>
                )}
            </div>
        </div>
    );
}

/** The unit of an amount. Empty is the unit the linked item is kept in. */
function UnitSelect({ value, onChange }: { value: string; onChange: (unit: string) => void }) {
    const options = unitOptionsForBase(undefined);
    const current = normalizeUnit(value);
    return (
        <select
            aria-label="Unit"
            value={current}
            onChange={(e) => onChange(e.target.value)}
            className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm focus:ring-1 focus:ring-ring focus:outline-none"
        >
            <option value="">stock unit</option>
            {current && !options.some((o) => o.value === current) && <option value={current}>{value}</option>}
            {options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
            ))}
        </select>
    );
}
