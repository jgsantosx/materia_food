import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { listOrdersQuerySchema } from "@/modules/orders/orders.schemas";
import { listOrders } from "@/modules/orders/orders.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { paginated } from "@/shared/http/api-response";
import { parseParams, parseQuery } from "@/shared/http/request";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/orders — pedidos da loja, com filtros e paginação (orders.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "orders.read");
  const { items, meta } = await listOrders(access, parseQuery(request, listOrdersQuerySchema));
  return paginated(items, meta);
});
