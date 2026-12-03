'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { goodsReceiptsApi, type CreateGRNInput, type GRNListParams, type PaginatedGRNs } from '@/lib/api/goods-receipts';

const KEY = 'goods-receipts';
const EMPTY: PaginatedGRNs = { data: [], total: 0, page: 1, limit: 20, hasMore: false };

export function useGoodsReceipts(org: string, params?: GRNListParams) {
  return useQuery<PaginatedGRNs>({
    queryKey: [KEY, org, params],
    queryFn: () => goodsReceiptsApi.list(org, params),
    enabled: !!org,
    placeholderData: EMPTY,
    staleTime: 30_000,
  });
}

export function useGoodsReceipt(org: string, id: string) {
  return useQuery({
    queryKey: [KEY, org, id],
    queryFn: () => goodsReceiptsApi.get(org, id),
    enabled: !!org && !!id,
  });
}

/** The supplier bill for a posted receipt, with settle_error when a payment on receipt failed. */
export function useGoodsReceiptBill(org: string, id: string, enabled: boolean) {
  return useQuery({
    queryKey: [KEY, org, id, 'bill'],
    queryFn: () => goodsReceiptsApi.bill(org, id),
    enabled: !!org && !!id && enabled,
    staleTime: 15_000,
    retry: 1,
  });
}

/** Treasury accounts a supplier can be paid from on receipt, plus the tenant's auto-settle setting. */
export function useSettlementAccounts(org: string, enabled = true) {
  return useQuery({
    queryKey: ['settlement-accounts', org],
    queryFn: () => goodsReceiptsApi.settlementAccounts(org),
    enabled: !!org && enabled,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
}

export function useCreateGoodsReceipt(org: string, poId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateGRNInput) => goodsReceiptsApi.create(org, poId, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY, org] }),
  });
}

export function useCancelGoodsReceipt(org: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goodsReceiptsApi.cancel(org, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [KEY, org] });
      qc.invalidateQueries({ queryKey: ['purchase-orders', org] });
      qc.invalidateQueries({ queryKey: ['approval-requests', org] });
    },
  });
}

export function usePostGoodsReceipt(org: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goodsReceiptsApi.post(org, id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [KEY, org] });
      qc.invalidateQueries({ queryKey: ['purchase-orders', org] });
    },
  });
}
