'use client';

import { Button, Card, CardContent, CardHeader, Input } from '@/components/ui/base';
import { type Asset, type CreateAssetInput } from '@/lib/api/assets';
import { HolderPicker } from '@/components/inventory/HolderPicker';
import { useAssetCategories, useHolderNames, useHolders } from '@/hooks/useAssets';
import { useAssetClasses } from '@/hooks/useTaxes';
import { X } from 'lucide-react';
import { useState } from 'react';
import { DECIMAL_STEP, parseDecimal } from '@/lib/utils';

interface Props {
    org: string;
    asset?: Asset | null;
    isPending: boolean;
    onSubmit: (data: CreateAssetInput) => void;
    onClose: () => void;
}

const DEPRECIATION_METHODS = ['straight_line', 'declining_balance'];
const CONDITIONS = ['new', 'good', 'fair', 'poor'];

export function AssetFormDialog({ org, asset, isPending, onSubmit, onClose }: Props) {
    const { data: categories = [] } = useAssetCategories(org);
    const { data: assetClasses } = useAssetClasses(org);
    const hasStaff = useHolders(org).data?.available ?? false;
    const holderName = useHolderNames(org, [asset?.custodian_id]);
    const [custodianId, setCustodianId] = useState('');
    const [assetTag, setAssetTag] = useState(asset?.asset_tag ?? '');
    const [name, setName] = useState(asset?.name ?? '');
    const [categoryId, setCategoryId] = useState(asset?.category_id ?? '');
    const [serialNumber, setSerialNumber] = useState(asset?.serial_number ?? '');
    const [manufacturer, setManufacturer] = useState(asset?.manufacturer ?? '');
    const [model, setModel] = useState(asset?.model ?? '');
    const [purchaseDate, setPurchaseDate] = useState(asset?.purchase_date ? asset.purchase_date.slice(0, 10) : '');
    const [purchaseCost, setPurchaseCost] = useState(asset?.purchase_cost != null ? String(asset.purchase_cost) : '');
    const [salvageValue, setSalvageValue] = useState(asset?.salvage_value != null ? String(asset.salvage_value) : '');
    const [depreciationRate, setDepreciationRate] = useState(asset?.depreciation_rate != null ? String(asset.depreciation_rate) : '');
    const [depreciationMethod, setDepreciationMethod] = useState(asset?.depreciation_method ?? 'straight_line');
    const [kraCaClass, setKraCaClass] = useState(asset?.kra_ca_class ?? '');
    const [location, setLocation] = useState(asset?.location ?? '');
    const [condition, setCondition] = useState(asset?.condition ?? 'good');
    const [notes, setNotes] = useState(asset?.notes ?? '');

    const chosenClass = assetClasses?.classes.find((c) => c.code === kraCaClass);

    // A category's rate is the default for a new asset; a rate typed by hand stays.
    function chooseCategory(id: string) {
        const rateOf = (c: string) => categories.find((x) => x.id === c)?.depreciation_rate || 0;
        const typed = depreciationRate ? parseDecimal(depreciationRate) : 0;
        if (!asset && (!typed || typed === rateOf(categoryId ?? ''))) setDepreciationRate(rateOf(id) ? String(rateOf(id)) : '');
        setCategoryId(id);
    }

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!assetTag.trim() || !name.trim()) return;
        onSubmit({
            asset_tag: assetTag.trim(),
            name: name.trim(),
            category_id: categoryId || undefined,
            serial_number: serialNumber.trim() || undefined,
            manufacturer: manufacturer.trim() || undefined,
            model: model.trim() || undefined,
            purchase_date: purchaseDate ? new Date(purchaseDate).toISOString() : undefined,
            purchase_cost: purchaseCost ? parseDecimal(purchaseCost) : undefined,
            salvage_value: salvageValue ? parseDecimal(salvageValue) : undefined,
            depreciation_rate: depreciationRate ? parseDecimal(depreciationRate) : undefined,
            depreciation_method: depreciationMethod || undefined,
            kra_ca_class: kraCaClass || undefined,
            location: location.trim() || undefined,
            custodian_id: custodianId || undefined,
            condition: condition || undefined,
            notes: notes.trim() || undefined,
        });
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto">
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <h2 className="text-lg font-semibold">{asset ? 'Edit Asset' : 'New Asset'}</h2>
                        <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
                    </div>
                </CardHeader>
                <CardContent>
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Asset Tag *</span>
                                <Input value={assetTag} onChange={(e) => setAssetTag(e.target.value)} required />
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Name *</span>
                                <Input value={name} onChange={(e) => setName(e.target.value)} required />
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Category</span>
                                <select className="w-full border border-border rounded-md px-3 py-2 text-sm bg-background"
                                    value={categoryId ?? ''} onChange={(e) => chooseCategory(e.target.value)}>
                                    <option value="">— None —</option>
                                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Serial Number</span>
                                <Input value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} />
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Manufacturer</span>
                                <Input value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} />
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Model</span>
                                <Input value={model} onChange={(e) => setModel(e.target.value)} />
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Purchase Date</span>
                                <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Purchase Cost</span>
                                <Input type="number" step={DECIMAL_STEP} value={purchaseCost} onChange={(e) => setPurchaseCost(e.target.value)} placeholder="0.00" disabled={!!asset?.purchase_cost} />
                                {asset && <span className="text-xs text-muted-foreground">Booked in the ledger when the asset was registered.</span>}
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Salvage Value</span>
                                <Input type="number" step={DECIMAL_STEP} value={salvageValue} onChange={(e) => setSalvageValue(e.target.value)} placeholder="0.00" />
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Depreciation Rate (% a year)</span>
                                <Input type="number" min="0" max="100" step={DECIMAL_STEP} value={depreciationRate} onChange={(e) => setDepreciationRate(e.target.value)} placeholder="e.g. 12.5" />
                                <span className="text-xs text-muted-foreground">Each monthly run takes a twelfth. Leave empty for no depreciation, such as land.</span>
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Depreciation Method</span>
                                <select className="w-full border border-border rounded-md px-3 py-2 text-sm bg-background"
                                    value={depreciationMethod} onChange={(e) => setDepreciationMethod(e.target.value)}>
                                    {DEPRECIATION_METHODS.map((m) => <option key={m} value={m}>{m.replace(/_/g, ' ')}</option>)}
                                </select>
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Capital allowance class</span>
                                <select className="w-full border border-border rounded-md px-3 py-2 text-sm bg-background"
                                    value={kraCaClass} onChange={(e) => setKraCaClass(e.target.value)}>
                                    {/* A class once chosen can be changed, not taken away. */}
                                    <option value="" disabled={!!asset?.kra_ca_class}>No class yet</option>
                                    {kraCaClass && !chosenClass && <option value={kraCaClass}>{kraCaClass} (not in force now)</option>}
                                    {assetClasses?.classes.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                                </select>
                                <span className="text-xs text-muted-foreground">
                                    {assetClasses && !assetClasses.available
                                        ? 'The classes could not be read from Treasury. Save the asset and choose its class later.'
                                        : chosenClass?.notes || 'Says how the income tax return deducts the cost. It can be chosen later, too.'}
                                </span>
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Condition</span>
                                <select className="w-full border border-border rounded-md px-3 py-2 text-sm bg-background"
                                    value={condition} onChange={(e) => setCondition(e.target.value)}>
                                    {CONDITIONS.map((c) => <option key={c} value={c} className="capitalize">{c}</option>)}
                                </select>
                            </label>
                            <label className="space-y-1 block">
                                <span className="text-sm font-medium">Location</span>
                                <Input value={location} onChange={(e) => setLocation(e.target.value)} />
                            </label>
                            {!asset && hasStaff && (
                                <div className="space-y-1">
                                    <span className="text-sm font-medium">Held by</span>
                                    <HolderPicker org={org} value={custodianId} onChange={setCustodianId} />
                                    <span className="text-xs text-muted-foreground">The member of staff who has it. HR sees it in their file and when they leave.</span>
                                </div>
                            )}
                            {asset?.custodian_id && (
                                <div className="space-y-1">
                                    <span className="text-sm font-medium">Held by</span>
                                    <p className="py-2 text-sm">{holderName(asset.custodian_id)}</p>
                                    <span className="text-xs text-muted-foreground">Open the asset and add a transfer to hand it over.</span>
                                </div>
                            )}
                        </div>
                        <label className="space-y-1 block">
                            <span className="text-sm font-medium">Notes</span>
                            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes" />
                        </label>
                        <div className="flex justify-end gap-2 pt-2">
                            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
                            <Button type="submit" disabled={isPending}>{isPending ? 'Saving…' : asset ? 'Save Changes' : 'Create Asset'}</Button>
                        </div>
                    </form>
                </CardContent>
            </Card>
        </div>
    );
}
