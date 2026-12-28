import { apiClient } from './client';

export type RequisitionStatus =
  | 'draft' | 'submitted' | 'procurement_review' | 'approved' | 'rejected' | 'ordered' | 'completed';
export type RequestType = 'inventory' | 'external_item' | 'service';
export type Priority = 'low' | 'medium' | 'high' | 'critical';

export interface RequisitionLine {
  id?: string;
  item_type: 'inventory' | 'external' | 'service';
  item_id?: string | null;
  quantity: number;
  estimated_price?: number | null;
  description?: string;
  /** External-item details (item_type=external). */
  specifications?: string;
  /** Service details (item_type=service). */
  service_description?: string;
  expected_deliverables?: string;
  duration?: string;
  supplier_id?: string | null;
  urgent?: boolean;
  /** The approver's figure when it differs from the quantity asked for. */
  approved_quantity?: number | null;
  /** Filled when one requisition is read. */
  item_name?: string;
  item_sku?: string;
  /** issued = left stock, ordered = on a purchase order, empty = still open. */
  fulfilment?: 'issued' | 'ordered';
}

export interface Requisition {
  id: string;
  reference_number: string;
  request_type: RequestType;
  purpose: string;
  priority: Priority;
  status: RequisitionStatus;
  notes?: string;
  outlet_id?: string | null;
  project_id?: string | null;
  required_by_date?: string | null;
  lines?: RequisitionLine[];
  created_at: string;
}

export interface CreateRequisitionInput {
  request_type: RequestType;
  purpose: string;
  priority: Priority;
  required_by_date?: string | null;
  /** Destination branch/warehouse for inventory requisitions (maps to outlet_id). */
  outlet_id?: string | null;
  /** Links the requisition (and the resulting RFQ/PO/bill cost) to a project. */
  project_id?: string;
  notes?: string;
  lines: RequisitionLine[];
}

export interface RequisitionListParams {
  status?: RequisitionStatus;
  request_type?: RequestType;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedRequisitions {
  data: Requisition[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

/** Supplier and warehouse are needed for goods; a service requisition takes neither. */
export interface ConvertToPOInput {
  supplier_id?: string;
  warehouse_id?: string;
  currency?: string;
}

export interface ConvertToPOResult {
  purchase_order_id?: string;
  po_number?: string;
  total_amount?: number;
  /** Lines still open after this order. */
  lines_left?: number;
  service_deliveries_created?: number;
}

export interface IssueRequisitionInput {
  warehouse_id: string;
  notes?: string;
}

export interface IssueLineResult {
  line_id: string;
  sku?: string;
  name?: string;
  quantity: number;
  issued: boolean;
  ordered?: boolean;
  /** Why the line could not leave stock. */
  error?: string;
}

export interface IssueRequisitionResult {
  requisition_id: string;
  issued: number;
  total: number;
  status: RequisitionStatus;
  /** True when no line is left open. */
  completed: boolean;
  lines: IssueLineResult[];
}

/** A project a requisition can be raised for (projects-api owns them, inventory-api reads them). */
export interface ProjectOption {
  id: string;
  name: string;
  status?: string;
}

export const listProjectOptions = async (org: string): Promise<ProjectOption[]> =>
  (await apiClient.get<{ data?: ProjectOption[] }>(`/api/v1/${org}/inventory/lookups/projects`)).data ?? [];

const base = (org: string) => `/api/v1/${org}/inventory/requisitions`;

export const requisitionsApi = {
  list: (org: string, params?: RequisitionListParams): Promise<PaginatedRequisitions> =>
    apiClient.get<PaginatedRequisitions>(base(org), params),
  get: (org: string, id: string) => apiClient.get<Requisition>(`${base(org)}/${id}`),
  create: (org: string, data: CreateRequisitionInput) => apiClient.post<Requisition>(base(org), data),
  submit: (org: string, id: string) => apiClient.post<Requisition>(`${base(org)}/${id}/submit`, {}),
  review: (org: string, id: string) => apiClient.post<Requisition>(`${base(org)}/${id}/review`, {}),
  approve: (org: string, id: string) => apiClient.post<Requisition>(`${base(org)}/${id}/approve`, {}),
  reject: (org: string, id: string) => apiClient.post<Requisition>(`${base(org)}/${id}/reject`, {}),
  convertToPO: (org: string, id: string, data: ConvertToPOInput) =>
    apiClient.post<ConvertToPOResult>(`${base(org)}/${id}/convert-to-po`, data),
  /** Takes the open lines out of a warehouse. When no line could leave, the API answers 422 with
   *  the reason per line, which is a result to show and not a failure. */
  issue: async (org: string, id: string, data: IssueRequisitionInput): Promise<IssueRequisitionResult> => {
    try {
      return await apiClient.post<IssueRequisitionResult>(`${base(org)}/${id}/issue`, data);
    } catch (e) {
      const response = (e as { response?: { status?: number; data?: IssueRequisitionResult } }).response;
      if (response?.status === 422 && Array.isArray(response.data?.lines)) return response.data;
      throw e;
    }
  },
};
