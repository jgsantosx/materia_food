import { requireTenantAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { tenantParamsSchema, updateTenantBodySchema } from "@/modules/tenants/tenants.schemas";
import { getTenant, updateTenant } from "@/modules/tenants/tenants.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { tenantId: string };

/** GET /api/v1/tenants/{tenantId} — dados da empresa (qualquer membro ativo). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId } = parseParams(params, tenantParamsSchema);
  return ok(await getTenant(await requireTenantAccess(auth, tenantId)));
});

/** PATCH /api/v1/tenants/{tenantId} — edita os dados cadastrais (tenant.manage). */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId } = parseParams(params, tenantParamsSchema);
  const access = await requireTenantAccess(auth, tenantId, { permission: "tenant.manage", tenantWide: true });
  const input = await parseJsonBody(request, updateTenantBodySchema);
  return ok(await updateTenant(access, input, getClientInfo(request)));
});
