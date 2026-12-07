import { requirePlatformAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { listTenantsQuerySchema, platformCreateTenantBodySchema } from "@/modules/platform/platform.schemas";
import { createTenantWithOwner, listTenants } from "@/modules/platform/platform.service";
import { apiHandler } from "@/shared/http/api-handler";
import { created, paginated } from "@/shared/http/api-response";
import { parseJsonBody, parseQuery } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** GET /api/v1/platform/tenants — lista empresas (SUPER_ADMIN). */
export const GET = apiHandler(async (request) => {
  const auth = await requireSession(request);
  await requirePlatformAccess(auth, "platform.tenants.manage");
  const { items, meta } = await listTenants(parseQuery(request, listTenantsQuerySchema));
  return paginated(items, meta);
});

/** POST /api/v1/platform/tenants — cria empresa + loja e convida o proprietário. */
export const POST = apiHandler(async (request) => {
  const auth = await requireSession(request);
  const platform = await requirePlatformAccess(auth, "platform.tenants.manage");
  const input = await parseJsonBody(request, platformCreateTenantBodySchema);
  const result = await createTenantWithOwner(platform, { userId: auth.userId, name: auth.name }, input, getClientInfo(request));
  return created(result, `/api/v1/platform/tenants/${result.tenant.id}`);
});
