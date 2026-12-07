import { requireTenantAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { memberParamsSchema, updateMemberBodySchema } from "@/modules/members/members.schemas";
import { revokeMember, updateMember } from "@/modules/members/members.service";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent, ok } from "@/shared/http/api-response";
import { parseJsonBody, parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { tenantId: string; membershipId: string };

/** PATCH /api/v1/tenants/{tenantId}/members/{membershipId} — altera papel e/ou loja do membro. */
export const PATCH = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId, membershipId } = parseParams(params, memberParamsSchema);
  const access = await requireTenantAccess(auth, tenantId, { permission: "store.members.manage", tenantWide: true });
  const input = await parseJsonBody(request, updateMemberBodySchema);
  return ok(await updateMember(access, membershipId, input, getClientInfo(request)));
});

/** DELETE /api/v1/tenants/{tenantId}/members/{membershipId} — remove o acesso (status REVOKED). */
export const DELETE = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId, membershipId } = parseParams(params, memberParamsSchema);
  const access = await requireTenantAccess(auth, tenantId, { permission: "store.members.manage", tenantWide: true });
  await revokeMember(access, membershipId, getClientInfo(request));
  return noContent();
});
