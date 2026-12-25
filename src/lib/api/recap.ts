import { normaliseRecapResult } from '@bengo-hub/shared-ui-lib/recap';
import { apiClient } from './client';

export type InventoryRecapScope = 'business' | 'outlet';

function base(orgSlug: string) {
  return `/api/v1/${orgSlug}/inventory/recap`;
}

export const recapApi = {
  /** The business or one outlet's stock year. */
  get: (orgSlug: string, year: number, scope: InventoryRecapScope = 'business', outletId?: string) =>
    apiClient
      .get<unknown>(base(orgSlug), { year: String(year), scope, outlet_id: scope === 'outlet' ? outletId : undefined })
      .then(normaliseRecapResult),

  /** The signed-in staff member's own year (counts, adjustments, receipts). */
  mine: (orgSlug: string, year: number) =>
    apiClient.get<unknown>(`${base(orgSlug)}/me`, { year: String(year) }).then(normaliseRecapResult),

  /** The year the home banner promotes now, or null outside the season. */
  launcher: (orgSlug: string) => apiClient.get<unknown>(`${base(orgSlug)}/launcher`).then(normaliseRecapResult),

  /** Queues a recompute (202), or 429 inside the cooldown. */
  refresh: (orgSlug: string, body: { year: number; scope: InventoryRecapScope | 'staff'; outlet_id?: string }) =>
    apiClient.post<unknown>(`${base(orgSlug)}/refresh`, body),
};
