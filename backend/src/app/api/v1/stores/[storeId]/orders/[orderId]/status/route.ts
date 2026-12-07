import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { changeOrderStatusBodySchema, orderParamsSchema } from "@/modules/orders/orders.schemas";
import { changeOrderStatus } from "@/modules/orders/orders.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; orderId: string };

/**
 * POST /api/v1/stores/{storeId}/orders/{orderId}/status — próxima etapa do pedido.
 * A permissão depende da transição (aceitar, preparar, despachar, cancelar).
 */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, orderId } = parseParams(params, orderParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "orders.read");
  const input = await parseJsonBody(request, changeOrderStatusBodySchema);
  return ok(await changeOrderStatus(access, orderId, input, getClientInfo(request)));
});
