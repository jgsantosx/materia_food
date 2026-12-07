import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { orderParamsSchema } from "@/modules/orders/orders.schemas";
import { getOrder } from "@/modules/orders/orders.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseParams } from "@/shared/http/request";

type Params = { storeId: string; orderId: string };

/** GET /api/v1/stores/{storeId}/orders/{orderId} — detalhe com histórico e pagamentos (orders.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, orderId } = parseParams(params, orderParamsSchema);
  return ok(await getOrder(await requireStoreAccess(auth, storeId, "orders.read"), orderId));
});
