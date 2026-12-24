'use client';

import { PackageOpen, X } from 'lucide-react';
import { ItemSearchInput, type ItemResult } from '@/components/inventory/ItemSearchInput';
import type { BreakBulkLink } from '@/lib/break-bulk';

interface Props {
  orgSlug: string;
  /** The item being edited, so it cannot be chosen as its own pack. */
  itemId?: string;
  value: BreakBulkLink | null;
  onChange: (link: BreakBulkLink | null) => void;
  /** Name of the loose item's stock unit, e.g. "piece" or "sachet". */
  unitLabel?: string;
}

export function BreakBulkSection({ orgSlug, itemId, value, onChange, unitLabel }: Props) {
  const units = value?.units_per_parent ?? 0;
  const invalidUnits = value != null && !(units > 1);
  const pick = (it: ItemResult) => {
    if (it.id === itemId) return;
    onChange({
      parent_item_id: it.id,
      parent_sku: it.sku,
      parent_name: it.name,
      units_per_parent: value?.units_per_parent && value.units_per_parent > 1 ? value.units_per_parent : 0,
    });
  };

  return (
    <fieldset className="rounded-lg border p-3">
      <legend className="flex items-center gap-1.5 px-1 text-sm font-medium">
        <PackageOpen className="h-4 w-4" aria-hidden="true" />
        Sold loose from a pack
      </legend>
      <p className="mb-3 text-xs text-muted-foreground">
        For loose units sold out of a sealed pack (single sachets from a box, cigarettes from a carton). When loose stock runs
        out at a sale, packs are opened automatically if that is switched on in Settings.
      </p>
      {value ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Pack item</span>
            <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
              <span className="truncate">
                {value.parent_name || value.parent_sku || value.parent_item_id}
                {value.parent_sku ? <span className="ml-1 text-muted-foreground">({value.parent_sku})</span> : null}
              </span>
              <button type="button" onClick={() => onChange(null)} aria-label="Remove the pack link" className="rounded p-1 hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <label className="w-full sm:w-44">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">
              {unitLabel ? `${unitLabel}s per pack` : 'Loose units per pack'}
            </span>
            <input
              type="number"
              min={2}
              step="any"
              inputMode="decimal"
              value={units > 0 ? units : ''}
              onChange={(e) => onChange({ ...value, units_per_parent: Number(e.target.value) })}
              aria-invalid={invalidUnits}
              className="h-9 w-full rounded-md border bg-background px-3 text-sm aria-[invalid=true]:border-destructive"
            />
            {invalidUnits ? <span className="mt-1 block text-xs text-destructive">Enter more than 1.</span> : null}
          </label>
        </div>
      ) : (
        <ItemSearchInput
          orgSlug={orgSlug}
          value=""
          onSelect={pick}
          placeholder="Search the pack this item is sold out of"
          allowCreate={false}
          enableScan
          fixedDropdown
          type="GOODS"
        />
      )}
    </fieldset>
  );
}
