import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { listCustomersQuerySchema } from "@/modules/customers/customers.schemas";
import { listCustomers } from "@/modules/customers/customers.service";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { paginated } from "@/shared/http/api-response";
import { parseParams, parseQuery } from "@/shared/http/request";

type Params = { storeId: string };

/** GET /api/v1/stores/{storeId}/customers — clientes que já pediram nesta loja (customers.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId } = parseParams(params, storeParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "customers.read");
  const { items, meta } = await listCustomers(access, parseQuery(request, listCustomersQuerySchema));
  return paginated(items, meta);
});
