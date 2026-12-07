import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { anonymizeCustomer } from "@/modules/customers/customer-privacy.service";
import { anonymizeCustomerBodySchema, customerParamsSchema } from "@/modules/customers/customers.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; customerId: string };

/** POST /api/v1/stores/{storeId}/customers/{customerId}/anonymize — anonimização irreversível (LGPD; customers.manage). */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, customerId } = parseParams(params, customerParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "customers.manage");
  await parseJsonBody(request, anonymizeCustomerBodySchema);
  return ok(await anonymizeCustomer(access, customerId, getClientInfo(request)));
});
