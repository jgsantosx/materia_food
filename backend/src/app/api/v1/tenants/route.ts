import { requireSession } from "@/modules/auth/request-auth";
import { createTenantBodySchema } from "@/modules/tenants/tenants.schemas";
import { createTenantForUser } from "@/modules/tenants/tenants.service";
import { apiHandler } from "@/shared/http/api-handler";
import { created } from "@/shared/http/api-response";
import { parseJsonBody } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** POST /api/v1/tenants — onboarding: cria a empresa e a primeira loja; o usuário vira OWNER. */
export const POST = apiHandler(async (request) => {
  const auth = await requireSession(request);
  const input = await parseJsonBody(request, createTenantBodySchema);
  const result = await createTenantForUser(auth, input, getClientInfo(request));
  return created(result, `/api/v1/tenants/${result.tenant.id}`);
});
