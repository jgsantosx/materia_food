import { requireStoreAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { exportCustomerData } from "@/modules/customers/customer-privacy.service";
import { customerParamsSchema } from "@/modules/customers/customers.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { storeId: string; customerId: string };

/** GET /api/v1/stores/{storeId}/customers/{customerId}/export — dados do titular em JSON (LGPD; customers.manage). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { storeId, customerId } = parseParams(params, customerParamsSchema);
  const access = await requireStoreAccess(auth, storeId, "customers.manage");
  return ok(await exportCustomerData(access, customerId, getClientInfo(request)), {
    headers: { "Content-Disposition": `attachment; filename="cliente-${customerId}.json"` },
  });
});
