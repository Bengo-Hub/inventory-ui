'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Repeat, Save, X } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, Input } from '@/components/ui/base';
import { ItemSearchInput, type ItemResult } from '@/components/inventory/ItemSearchInput';
import { apiErrorMessage } from '@/lib/api/error-message';
import { itemsApi } from '@/lib/api/items';

/**
 * Interchangeable items (C37). Items in the same substitute group replace each other both ways;
 * alternatives are one-way (this item may be replaced by them). The POS till offers one that is in
 * stock when this item runs short. Hidden while the tenant has the setting off.
 */
export function InterchangeableCard({ orgSlug, itemId, canEdit }: { orgSlug: string; itemId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const key = ['item-alternatives', orgSlug, itemId];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => itemsApi.getAlternatives(orgSlug, itemId), enabled: !!itemId });
  const [group, setGroup] = useState('');
  const [alts, setAlts] = useState<Array<{ id: string; name: string }>>([]);
  const [search, setSearch] = useState('');

  // Load the saved link into the form whenever a fresh copy arrives (state adjusted during render,
  // React's pattern for deriving editable state from changed data).
  const [loadedFrom, setLoadedFrom] = useState<typeof data>(undefined);
  if (data?.enabled && data !== loadedFrom) {
    setLoadedFrom(data);
    setGroup(data.link?.group ?? '');
    const names = new Map(data.items.map((i) => [i.item_id, i.name]));
    setAlts((data.link?.alternatives ?? []).map((id) => ({ id, name: names.get(id) ?? id.slice(0, 8) })));
  }

  const save = useMutation({
    mutationFn: () => itemsApi.setInterchangeable(orgSlug, itemId, { group: group.trim(), alternatives: alts.map((a) => a.id) }),
    onSuccess: () => {
      toast.success('Interchangeable items saved');
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: async (e) => toast.error(await apiErrorMessage(e, 'Could not save')),
  });

  if (isLoading || !data?.enabled) return null;

  const add = (it: ItemResult) => {
    setSearch('');
    if (it.id === itemId || alts.some((a) => a.id === it.id)) return;
    setAlts((prev) => [...prev, { id: it.id, name: it.name }]);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Repeat className="h-4 w-4 text-primary" />
          <h2 className="text-lg font-semibold">Interchangeable items</h2>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Substitute group</label>
          <Input
            value={group}
            disabled={!canEdit}
            maxLength={60}
            placeholder="e.g. cooking oil 1l"
            onChange={(e) => setGroup(e.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">Items with the same group name replace each other both ways.</p>
        </div>
        <div className="space-y-2">
          <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">One-way alternatives</label>
          <div className="flex flex-wrap gap-2">
            {alts.map((a) => (
              <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-accent/20 px-3 py-1 text-xs">
                {a.name}
                {canEdit && (
                  <button aria-label={`Remove ${a.name}`} onClick={() => setAlts((prev) => prev.filter((x) => x.id !== a.id))}>
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
            {alts.length === 0 && <span className="text-xs text-muted-foreground">None</span>}
          </div>
          {canEdit && (
            <ItemSearchInput orgSlug={orgSlug} value={search} onSelect={add} placeholder="Add an alternative" allowCreate={false} />
          )}
        </div>
        {data.items.length > 0 && (
          <div className="space-y-1">
            <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Can replace this item now</p>
            {data.items.map((i) => (
              <div key={i.item_id} className="flex items-center justify-between text-sm">
                <span>{i.name} <span className="text-xs text-muted-foreground">{i.sku}</span></span>
                <span className="flex items-center gap-2">
                  <Badge variant="outline">{i.relation === 'group' ? 'group' : 'alternative'}</Badge>
                  <span className={i.available > 0 ? '' : 'text-muted-foreground'}>{i.available} available</span>
                </span>
              </div>
            ))}
          </div>
        )}
        {canEdit && (
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
