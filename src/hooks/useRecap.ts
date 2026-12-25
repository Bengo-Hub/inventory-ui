'use client';

import { useMutation, useQuery, useQueryClient, type Query } from '@tanstack/react-query';
import { isRecapComputing, recapPollDelay, type RecapResult } from '@bengo-hub/shared-ui-lib/recap';
import { recapApi, type InventoryRecapScope } from '@/lib/api/recap';

const KEY = 'inventory-recap';
const STALE_MS = 10 * 60 * 1000;

/** While inventory-api computes (202), poll with the shared bounded backoff, then stop. */
function pollWhileComputing(query: Query<RecapResult, Error, RecapResult, readonly unknown[]>): number | false {
  return isRecapComputing(query.state.data) ? recapPollDelay(query.state.dataUpdateCount - 1) : false;
}

export function useRecap(orgSlug: string, year: number, scope: InventoryRecapScope, outletId?: string, enabled = true) {
  return useQuery({
    queryKey: [KEY, orgSlug, year, scope, scope === 'outlet' ? outletId ?? '' : ''],
    queryFn: () => recapApi.get(orgSlug, year, scope, outletId),
    enabled: enabled && !!orgSlug && year > 2000 && (scope !== 'outlet' || !!outletId),
    staleTime: STALE_MS,
    retry: 1,
    refetchInterval: pollWhileComputing,
  });
}

export function useMyRecap(orgSlug: string, year: number, enabled = true) {
  return useQuery({
    queryKey: [KEY, 'me', orgSlug, year],
    queryFn: () => recapApi.mine(orgSlug, year),
    enabled: enabled && !!orgSlug && year > 2000,
    staleTime: STALE_MS,
    retry: 1,
    refetchInterval: pollWhileComputing,
  });
}

/** The home banner's recap; quiet on errors (no banner without the plan feature). */
export function useRecapLauncher(orgSlug: string) {
  return useQuery({
    queryKey: [KEY, 'launcher', orgSlug],
    queryFn: () => recapApi.launcher(orgSlug).catch(() => null),
    enabled: !!orgSlug,
    staleTime: 60 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: pollWhileComputing,
  });
}

export function useRefreshRecap(orgSlug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { year: number; scope: InventoryRecapScope | 'staff'; outlet_id?: string }) => recapApi.refresh(orgSlug, body),
    onSuccess: (_d, body) => {
      const key = body.scope === 'staff' ? [KEY, 'me', orgSlug, body.year] : [KEY, orgSlug, body.year];
      qc.setQueriesData({ queryKey: key }, { status: 'computing' } as RecapResult);
      qc.invalidateQueries({ queryKey: key });
    },
  });
}
