import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { customerParamsSchema } from "@/modules/customers/customers.schemas";
import { getCustomer } from "@/modules/customers/customers.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseParams } from "@/shared/http/request";

type Params = { storeId: string; customerId: string };

/** GET /api/v1/stores/{storeId}/customers/{customerId} — cadastro, endereços e pedidos nesta loja (customers.read). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, customerId } = parseParams(params, customerParamsSchema);
  return ok(await getCustomer(await requireStoreAccess(auth, storeId, "customers.read"), customerId));
});
