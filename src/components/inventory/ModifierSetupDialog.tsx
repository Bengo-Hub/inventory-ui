'use client';

import { Button, Card, CardContent, CardHeader, Input } from '@/components/ui/base';
import { useSaveModifierSetup } from '@/hooks/use-modifiers';
import { apiErrorMessage } from '@/lib/api/error-message';
import type { ModifierSetup } from '@/lib/api/modifiers';
import { Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

interface Props {
    orgSlug: string;
    setup: ModifierSetup;
    onClose: () => void;
}

/** The company's own words for the kinds of choices, and its ready-made groups. */
export function ModifierSetupDialog({ orgSlug, setup, onClose }: Props) {
    const [kinds, setKinds] = useState(setup.kinds);
    const [sets, setSets] = useState(setup.sets);
    const save = useSaveModifierSetup(orgSlug);

    const setKind = (code: string, change: { label?: string; line_prefix?: string }) =>
        setKinds((prev) => prev.map((k) => (k.code === code ? { ...k, ...change } : k)));

    const done = {
        onSuccess: () => { toast.success('Saved'); onClose(); },
        onError: async (e: unknown) => { toast.error(await apiErrorMessage(e, 'The changes could not be saved')); },
    };

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        save.mutate(
            {
                kinds: kinds.map(({ code, label, line_prefix }) => ({ code, label, line_prefix })),
                // Only sent when a group was removed: an empty list goes back to the standard groups.
                ...(sets.length !== setup.sets.length ? { sets } : {}),
            },
            done,
        );
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative z-50 w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto">
                <Card>
                    <CardHeader>
                        <div className="flex items-center justify-between">
                            <h2 className="text-lg font-semibold">Names and docket words</h2>
                            <button type="button" aria-label="Close" onClick={onClose} className="p-1 rounded-lg hover:bg-accent transition-colors">
                                <X className="h-5 w-5 text-muted-foreground" />
                            </button>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={handleSubmit} className="space-y-5">
                            <div className="space-y-2">
                                <div className="grid grid-cols-[1fr_1fr] gap-3 text-xs text-muted-foreground">
                                    <span>Name of the kind</span>
                                    <span>Printed before the choice</span>
                                </div>
                                {kinds.map((k) => (
                                    <div key={k.code} className="grid grid-cols-[1fr_1fr] gap-3">
                                        <Input aria-label={`Name of ${k.code}`} value={k.label} maxLength={40} required onChange={(e) => setKind(k.code, { label: e.target.value })} />
                                        <Input
                                            aria-label={`Words printed before ${k.label}`}
                                            value={k.line_prefix}
                                            maxLength={40}
                                            placeholder={k.code === 'choice' ? 'The name of the group' : 'Nothing, only the choice'}
                                            onChange={(e) => setKind(k.code, { line_prefix: e.target.value })}
                                        />
                                    </div>
                                ))}
                                <p className="text-xs text-muted-foreground">
                                    With the word &ldquo;With&rdquo;, a docket prints &ldquo;With: Chips, Kachumbari&rdquo;. Bills already made keep their words.
                                </p>
                            </div>

                            <div className="space-y-2 border-t border-border pt-4">
                                <p className="text-sm font-medium">Ready-made groups</p>
                                {sets.map((s) => (
                                    <div key={s.code} className="flex items-center justify-between gap-3 rounded-lg border border-border/50 px-3 py-2">
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium">{s.name}</p>
                                            <p className="text-xs text-muted-foreground truncate">{s.options.map((o) => o.name).join(', ')}</p>
                                        </div>
                                        <button
                                            type="button"
                                            aria-label={`Remove ${s.name}`}
                                            disabled={sets.length === 1}
                                            onClick={() => setSets((prev) => prev.filter((x) => x.code !== s.code))}
                                            className="p-1 rounded hover:bg-destructive/10 text-destructive disabled:opacity-40"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                ))}
                                <p className="text-xs text-muted-foreground">
                                    Removing one does not change dishes that already use it. New ones are kept from the Add modifier group form.
                                </p>
                            </div>

                            <div className="flex gap-3 pt-2">
                                <Button type="button" variant="outline" disabled={save.isPending} onClick={() => save.mutate({ kinds: [], sets: [] }, done)}>
                                    Back to standard
                                </Button>
                                <Button type="submit" className="flex-1" disabled={save.isPending}>
                                    {save.isPending ? 'Saving...' : 'Save'}
                                </Button>
                            </div>
                        </form>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
