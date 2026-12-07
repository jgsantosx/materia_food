import { requireTenantAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { memberParamsSchema } from "@/modules/members/members.schemas";
import { resendInvitation } from "@/modules/members/members.service";
import { apiHandler } from "@/shared/http/api-handler";
import { accepted } from "@/shared/http/api-response";
import { parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** POST /api/v1/tenants/{tenantId}/members/{membershipId}/invitation — reenvia o convite pendente. */
export const POST = apiHandler<{ tenantId: string; membershipId: string }>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId, membershipId } = parseParams(params, memberParamsSchema);
  const access = await requireTenantAccess(auth, tenantId, { permission: "store.members.manage", tenantWide: true });
  await resendInvitation(access, { userId: auth.userId, name: auth.name }, membershipId, getClientInfo(request));
  return accepted("Convite reenviado.");
});
