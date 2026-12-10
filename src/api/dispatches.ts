import api from './client';
import type { ApiResponse, DispatchOrder, DispatchStatus } from '../types';
import type { DispatchLineItemInput } from './orgs';

export const listDispatches = () =>
  api.get<ApiResponse<DispatchOrder[]>>('/dispatches').then(r => r.data);

export const getDispatchSummary = (id: string) =>
  api.get<ApiResponse<string>>(`/dispatches/${id}/summary`).then(r => r.data);

export interface ProofOfDeliveryInput {
  receiver_name: string;
  signature_or_photo_url: string;
}

/**
 * Move a dispatch to `status`. `proofOfDelivery` is required by the backend
 * when `status` is `DELIVERED` (rejected with a 400 otherwise) and ignored
 * for every other status. `returnToGodownId` is only used when `status` is
 * `RETURNED` — the godown the shipment's stock is credited back into; the
 * server picks a sensible default when it is omitted.
 */
export const updateDispatchStatus = (
  id: string,
  status: DispatchStatus,
  proofOfDelivery?: ProofOfDeliveryInput,
  returnToGodownId?: string,
) =>
  api
    .put<ApiResponse<DispatchOrder>>(`/dispatches/${id}/status`, {
      status,
      proof_of_delivery: proofOfDelivery,
      return_to_godown_id: returnToGodownId || undefined,
    })
    .then(r => r.data);

/**
 * Replace a dispatch's stock lines. Allowed until it is LOADED; the server
 * puts the old quantities back into stock and draws the new ones.
 */
export const updateDispatchLineItems = (id: string, lineItems: DispatchLineItemInput[]) =>
  api
    .put<ApiResponse<DispatchOrder>>(`/dispatches/${id}/line-items`, {
      line_items: lineItems.map(li => ({
        stock_description: li.stockDescription,
        requested_quantity: li.requestedQuantity,
      })),
    })
    .then(r => r.data);
