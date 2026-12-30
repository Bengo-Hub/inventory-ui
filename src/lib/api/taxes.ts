import { apiClient } from './client';

/** A tax code sourced + cached from treasury-api (the platform source of truth). */
export interface TaxCode {
  code: string;
  name: string;
  rate: number;
  tax_type: string;
  is_default: boolean;
  /** KRA band letter the code reaches eTIMS as (A exempt, B 16%, C zero, D non-VAT, E 8%). */
  kra_code?: string;
}

/** A capital allowance class in force. Treasury keeps the rates and the calculation. */
export interface AssetClass {
  code: string;
  name: string;
  notes?: string;
}

export const taxesApi = {
  list: async (orgSlug: string): Promise<TaxCode[]> => {
    const res = await apiClient.get<{ tax_codes: TaxCode[]; total: number } | TaxCode[]>(
      `/api/v1/${orgSlug}/inventory/taxes`,
    );
    return Array.isArray(res) ? res : res.tax_codes ?? [];
  },
  /** available is false when treasury could not be read. */
  assetClasses: (orgSlug: string) =>
    apiClient.get<{ classes: AssetClass[]; available: boolean }>(`/api/v1/${orgSlug}/inventory/asset-classes`),
};
