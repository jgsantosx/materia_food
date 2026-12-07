import { requirePlatformAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { platformUpdateTenantBodySchema } from "@/modules/platform/platform.schemas";
import { getTenantDetails, platformUpdateTenant } from "@/modules/platform/platform.service";
import { tenantParamsSchema } from "@/modules/tenants/tenants.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { tenantId: string };

/** GET /api/v1/platform/tenants/{tenantId} — empresa com lojas e proprietários. */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  await requirePlatformAccess(auth, "platform.tenants.manage");
  const { tenantId } = parseParams(params, tenantParamsSchema);
  return ok(await getTenantDetails(tenantId));
});

/** PATCH /api/v1/platform/tenants/{tenantId} — edita dados e status (ACTIVE/SUSPENDED/CANCELED). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const platform = await requirePlatformAccess(auth, "platform.tenants.manage");
  const { tenantId } = parseParams(params, tenantParamsSchema);
  const input = await parseJsonBody(request, platformUpdateTenantBodySchema);
  return ok(await platformUpdateTenant(platform, tenantId, input, getClientInfo(request)));
});
