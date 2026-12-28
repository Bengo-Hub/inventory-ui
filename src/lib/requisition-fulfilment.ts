// What staff can do with an approved requisition, and how its result is worded.

import type { IssueRequisitionResult, Requisition, RequisitionLine } from './api/requisitions';

export type FulfilMode = 'issue' | 'order';

/** Only an approved requisition is fulfilled. Goods in the catalogue can come from stock; every
 *  type can be ordered (a service becomes a service delivery record). */
export function fulfilModes(r: Pick<Requisition, 'status' | 'request_type'>): FulfilMode[] {
  if (r.status !== 'approved') return [];
  return r.request_type === 'inventory' ? ['issue', 'order'] : ['order'];
}

export function lineName(l: RequisitionLine): string {
  return l.item_name || l.description || l.service_description || 'Unnamed line';
}

export function lineQuantity(l: RequisitionLine): number {
  return l.approved_quantity ?? l.quantity;
}

/** The toast after issuing: all out, some out, or none. */
export function issueSummary(res: IssueRequisitionResult): { ok: boolean; message: string } {
  if (res.completed) return { ok: true, message: 'All goods issued' };
  const failed = res.lines.filter((l) => l.error).length;
  const lines = failed === 1 ? '1 line' : `${failed} lines`;
  return res.issued > 0
    ? { ok: false, message: `${lines} could not be issued. The rest left stock.` }
    : { ok: false, message: 'Nothing could be issued from this warehouse' };
}
