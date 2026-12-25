'use client';

import { useMemo } from 'react';
import { RecapLauncher, asRecap, recapBrandFromTenant } from '@bengo-hub/shared-ui-lib/recap';
import { useRecapLauncher } from '@/hooks/useRecap';
import { useBranding } from '@/providers/branding-provider';

/**
 * Year in Review banner on the home page in season. inventory-api decides the dates and
 * whether the user sees the business year or their own; outside the season nothing shows.
 */
export function YearInReviewBanner({ orgSlug }: { orgSlug: string }) {
  const launcher = useRecapLauncher(orgSlug);
  const { tenant } = useBranding();
  const brand = useMemo(() => recapBrandFromTenant(tenant), [tenant]);
  return (
    <RecapLauncher
      recap={asRecap(launcher.data)}
      brand={brand}
      appKey="inventory"
      href={`/${orgSlug}/reports/year-in-review`}
    />
  );
}
