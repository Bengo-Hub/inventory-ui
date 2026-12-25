'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { RecapPanel, asRecap, isRecapComputing, recapBrandFromTenant } from '@bengo-hub/shared-ui-lib/recap';
import { useMyRecap, useRecap, useRefreshRecap } from '@/hooks/useRecap';
import type { InventoryRecapScope } from '@/lib/api/recap';
import { useBranding } from '@/providers/branding-provider';
import { useOutletStore } from '@/store/outlet';
import { cn } from '@/lib/utils';

type Tab = InventoryRecapScope | 'staff';

function recentYears(now = new Date()): number[] {
  const y = now.getFullYear();
  return [y, y - 1, y - 2];
}

export default function InventoryYearInReviewPage() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const years = useMemo(() => recentYears(), []);
  const [year, setYear] = useState(years[0]);
  const [tab, setTab] = useState<Tab>('business');
  const outletId = useOutletStore((s) => s.selectedOutletId) ?? undefined;
  const { tenant } = useBranding();
  const brand = useMemo(() => recapBrandFromTenant(tenant), [tenant]);

  const business = useRecap(orgSlug, year, tab === 'outlet' ? 'outlet' : 'business', outletId, tab !== 'staff');
  const mine = useMyRecap(orgSlug, year, tab === 'staff');
  const q = tab === 'staff' ? mine : business;
  const refresh = useRefreshRecap(orgSlug);

  const onRefresh = () =>
    refresh.mutate(
      { year, scope: tab, outlet_id: tab === 'outlet' ? outletId : undefined },
      {
        onError: (err: unknown) => {
          const status = (err as { response?: { status?: number } })?.response?.status;
          toast.error(status === 429 ? 'Refreshed a moment ago. Try again in a few minutes.' : 'The year in review could not be refreshed.');
        },
      },
    );

  const tabs: { key: Tab; label: string; hidden?: boolean }[] = [
    { key: 'business', label: 'Business' },
    { key: 'outlet', label: 'This outlet', hidden: !outletId },
    { key: 'staff', label: 'My year' },
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-3">
      {/* The panel's hero carries the title; this row only picks whose year it shows. */}
      <div role="tablist" aria-label="Recap view" className="flex flex-wrap items-center gap-2">
        <Link href={`/${orgSlug}`} className="rounded-md p-1 hover:bg-muted" aria-label="Back to dashboard">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        {tabs
          .filter((t) => !t.hidden)
          .map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                'rounded-md px-4 py-2 text-sm font-medium transition-colors',
                tab === t.key ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80',
              )}
            >
              {t.label}
            </button>
          ))}
      </div>
      <RecapPanel
        appKey="inventory"
        recap={asRecap(q.data)}
        brand={brand}
        loading={q.isLoading || isRecapComputing(q.data)}
        error={q.isError ? q.error : undefined}
        onRetry={() => q.refetch()}
        onRefresh={onRefresh}
        refreshing={refresh.isPending}
        years={years}
        year={year}
        onYearChange={setYear}
      />
    </div>
  );
}
