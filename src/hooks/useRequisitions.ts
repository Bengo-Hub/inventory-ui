'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listProjectOptions,
  requisitionsApi,
  type CreateRequisitionInput,
  type RequisitionListParams,
  type PaginatedRequisitions,
  type ConvertToPOInput,
  type IssueRequisitionInput,
} from '@/lib/api/requisitions';

const KEY = 'requisitions';
const EMPTY: PaginatedRequisitions = { data: [], total: 0, page: 1, limit: 20, hasMore: false };

export function useRequisitions(org: string, params?: RequisitionListParams) {
  return useQuery<PaginatedRequisitions>({
    queryKey: [KEY, org, params],
    queryFn: () => requisitionsApi.list(org, params),
    enabled: !!org,
    placeholderData: EMPTY,
    staleTime: 60_000,
  });
}

/** The tenant's projects for pickers and names. A tenant without the projects app gets an error or an
 *  empty list, and the requisition works without a project either way. */
export function useProjectOptions(org: string, enabled = true) {
  return useQuery({
    queryKey: ['project-options', org],
    queryFn: () => listProjectOptions(org),
    enabled: !!org && enabled,
    staleTime: 60_000,
    retry: false,
  });
}

export function useRequisition(org: string, id: string) {
  return useQuery({
    queryKey: [KEY, org, id],
    queryFn: () => requisitionsApi.get(org, id),
    enabled: !!org && !!id,
  });
}

export function useCreateRequisition(org: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateRequisitionInput) => requisitionsApi.create(org, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY, org] }),
  });
}

function useTransition(org: string, fn: (org: string, id: string) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fn(org, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY, org] }),
  });
}

export const useSubmitRequisition = (org: string) => useTransition(org, requisitionsApi.submit);
export const useReviewRequisition = (org: string) => useTransition(org, requisitionsApi.review);
export const useApproveRequisition = (org: string) => useTransition(org, requisitionsApi.approve);
export const useRejectRequisition = (org: string) => useTransition(org, requisitionsApi.reject);

export function useConvertRequisitionToPO(org: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: ConvertToPOInput }) =>
      requisitionsApi.convertToPO(org, id, data),
    onSuccess: () => {
      for (const key of [KEY, 'purchase-orders']) qc.invalidateQueries({ queryKey: [key, org] });
    },
  });
}

export function useIssueRequisition(org: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: IssueRequisitionInput }) =>
      requisitionsApi.issue(org, id, data),
    onSuccess: () => {
      for (const key of [KEY, 'stock', 'adjustments', 'inventory-summary']) qc.invalidateQueries({ queryKey: [key, org] });
    },
  });
}
