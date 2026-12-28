'use client';

// DataTable column definitions for the Reorder Suggestions report, following the
// <page>-columns.tsx convention.

import type { DataTableColumn } from '@bengo-hub/shared-ui-lib/data-table';
import type { ReorderSuggestion } from '@/lib/api/reports';

function qty(n: number, unit?: string) {
  const text = n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return unit ? `${text} ${unit}` : text;
}

export function buildReorderColumns(locationName: (id: string) => string): DataTableColumn<ReorderSuggestion>[] {
  return [
    {
      key: 'name',
      header: 'Item',
      primary: true,
      sortable: true,
      accessor: (s) => s.name,
      render: (s) => (
        <span className="font-medium">
          {s.name}
          <span className="block text-xs text-muted-foreground font-mono">{s.sku}</span>
        </span>
      ),
    },
    {
      key: 'warehouse_id',
      header: 'Location',
      hideBelow: 'md',
      filterable: true,
      accessor: (s) => locationName(s.warehouse_id),
      cellClassName: 'text-muted-foreground',
    },
    {
      key: 'available',
      header: 'In stock',
      align: 'right',
      sortable: true,
      accessor: (s) => s.available,
      cellClassName: 'tabular-nums',
      render: (s) => qty(s.available, s.unit),
    },
    {
      key: 'on_order',
      header: 'On order',
      align: 'right',
      hideBelow: 'md',
      accessor: (s) => s.on_order,
      cellClassName: 'tabular-nums text-muted-foreground',
      render: (s) => (s.on_order > 0 ? qty(s.on_order, s.unit) : '—'),
    },
    {
      key: 'daily_rate',
      header: 'Sells a day',
      align: 'right',
      hideBelow: 'lg',
      sortable: true,
      accessor: (s) => s.daily_rate,
      cellClassName: 'tabular-nums text-muted-foreground',
      render: (s) => (s.daily_rate > 0 ? qty(s.daily_rate) : '—'),
    },
    {
      key: 'days_of_cover',
      header: 'Lasts',
      align: 'right',
      sortable: true,
      accessor: (s) => s.days_of_cover ?? Number.MAX_SAFE_INTEGER,
      cellClassName: 'tabular-nums',
      render: (s) =>
        s.days_of_cover == null ? (
          <span className="text-muted-foreground">At reorder level</span>
        ) : (
          <span className={s.days_of_cover < 3 ? 'font-semibold text-destructive' : ''}>
            {qty(s.days_of_cover)} days
          </span>
        ),
    },
    {
      key: 'suggested_quantity',
      header: 'Order',
      align: 'right',
      sortable: true,
      accessor: (s) => s.suggested_quantity,
      cellClassName: 'tabular-nums font-semibold',
      render: (s) => qty(s.suggested_quantity, s.unit),
    },
    {
      key: 'preferred_supplier_id',
      header: 'Supplier',
      hideBelow: 'lg',
      filterable: true,
      accessor: (s) => s.preferred_supplier_name ?? '—',
      cellClassName: 'text-muted-foreground',
    },
  ];
}
