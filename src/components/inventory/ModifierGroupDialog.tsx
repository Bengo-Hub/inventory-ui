'use client';

import { Button, Card, CardContent, CardHeader } from '@/components/ui/base';
import { ItemSearchInput } from '@/components/inventory/ItemSearchInput';
import { ModifierGroupFields } from '@/components/inventory/ModifierGroupFields';
import type { ModifierGroup, ModifierGroupPayload, ModifierSetup } from '@/lib/api/modifiers';
import { emptyGroup, groupFromSaved, groupPayload, groupProblem, type GroupDraft } from '@/lib/modifier-draft';
import { X } from 'lucide-react';
import { useState } from 'react';

interface Dish {
    id: string;
    name: string;
    sku: string;
}

interface Props {
    orgSlug: string;
    setup: ModifierSetup | undefined;
    /** The saved group to change. */
    editing: ModifierGroup | null;
    /** A saved group to add to other dishes. */
    copyFrom: ModifierGroup | null;
    isPending: boolean;
    onUpdate: (data: ModifierGroupPayload) => void;
    /** `keep` is the draft to keep as a ready-made group, when that was asked for. */
    onAttach: (itemIds: string[], data: ModifierGroupPayload, keep: GroupDraft | null) => void;
    onClose: () => void;
}

export function ModifierGroupDialog({ orgSlug, setup, editing, copyFrom, isPending, onUpdate, onAttach, onClose }: Props) {
    const [draft, setDraft] = useState<GroupDraft>(() =>
        editing ? groupFromSaved(editing) : copyFrom ? groupFromSaved(copyFrom, true) : emptyGroup(),
    );
    const [dishes, setDishes] = useState<Dish[]>([]);
    const [keep, setKeep] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        const wrong = !draft.kind
            ? 'Choose what kind of choice this is'
            : !editing && dishes.length === 0
              ? 'Choose at least one dish'
              : groupProblem(draft);
        setProblem(wrong);
        if (wrong) return;
        if (editing) onUpdate(groupPayload(draft));
        else onAttach(dishes.map((d) => d.id), groupPayload(draft), keep ? draft : null);
    }

    const title = editing ? 'Edit modifier group' : copyFrom ? 'Add this group to other dishes' : 'Add modifier group';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative z-50 w-full max-w-3xl mx-4 max-h-[90vh] overflow-y-auto">
                <Card>
                    <CardHeader>
                        <div className="flex items-center justify-between">
                            <h2 className="text-lg font-semibold">{title}</h2>
                            <button type="button" aria-label="Close" onClick={onClose} className="p-1 rounded-lg hover:bg-accent transition-colors">
                                <X className="h-5 w-5 text-muted-foreground" />
                            </button>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={handleSubmit} className="space-y-5">
                            {editing ? (
                                <p className="text-sm">
                                    <span className="text-muted-foreground">Dish: </span>
                                    <span className="font-medium">{editing.item_name || editing.item_id}</span>
                                    {editing.item_sku && <span className="ml-1.5 text-xs text-muted-foreground font-mono">({editing.item_sku})</span>}
                                </p>
                            ) : (
                                <div className="space-y-2">
                                    <label className="text-sm font-medium">Dishes *</label>
                                    <ItemSearchInput
                                        orgSlug={orgSlug}
                                        value=""
                                        onSelect={(item) =>
                                            setDishes((prev) =>
                                                prev.some((d) => d.id === item.id)
                                                    ? prev
                                                    : [...prev, { id: item.id, name: item.name, sku: item.sku }],
                                            )
                                        }
                                        placeholder="Search for a dish to add…"
                                        allowCreate={false}
                                        fixedDropdown
                                    />
                                    {dishes.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">Add every dish that should offer this choice.</p>
                                    ) : (
                                        <div className="flex flex-wrap gap-1.5">
                                            {dishes.map((d) => (
                                                <span key={d.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-accent/30 px-2.5 py-1 text-xs">
                                                    {d.name}
                                                    <button
                                                        type="button"
                                                        aria-label={`Remove ${d.name}`}
                                                        onClick={() => setDishes((prev) => prev.filter((x) => x.id !== d.id))}
                                                        className="text-muted-foreground hover:text-destructive"
                                                    >
                                                        <X className="h-3 w-3" />
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            <ModifierGroupFields
                                orgSlug={orgSlug}
                                value={draft}
                                onChange={setDraft}
                                kinds={setup?.kinds ?? []}
                                sets={editing || copyFrom ? undefined : setup?.sets}
                            />

                            {!editing && (
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="rounded" />
                                    <span className="text-sm">Keep as a ready-made group for other dishes</span>
                                </label>
                            )}

                            {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}

                            <div className="flex gap-3 pt-2">
                                <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
                                    Cancel
                                </Button>
                                <Button type="submit" className="flex-1" disabled={isPending}>
                                    {isPending
                                        ? 'Saving...'
                                        : editing
                                          ? 'Save changes'
                                          : dishes.length > 1
                                            ? `Add to ${dishes.length} dishes`
                                            : 'Add to dish'}
                                </Button>
                            </div>
                        </form>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
