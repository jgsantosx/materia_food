import { requireTenantAccess } from "@/modules/access/access.service";
import { requireSession } from "@/modules/auth/request-auth";
import { inviteMemberBodySchema, listMembersQuerySchema, membersParamsSchema } from "@/modules/members/members.schemas";
import { inviteMember, listMembers } from "@/modules/members/members.service";
import { apiHandler } from "@/shared/http/api-handler";
import { created, paginated } from "@/shared/http/api-response";
import { parseJsonBody, parseParams, parseQuery } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

type Params = { tenantId: string };

/** GET /api/v1/tenants/{tenantId}/members — equipe da empresa (store.members.manage). */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId } = parseParams(params, membersParamsSchema);
  const access = await requireTenantAccess(auth, tenantId, { permission: "store.members.manage", tenantWide: true });
  const { items, meta } = await listMembers(access, parseQuery(request, listMembersQuerySchema));
  return paginated(items, meta);
});

/** POST /api/v1/tenants/{tenantId}/members — convida um membro por e-mail. */
export const POST = apiHandler<Params>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId } = parseParams(params, membersParamsSchema);
  const access = await requireTenantAccess(auth, tenantId, { permission: "store.members.manage", tenantWide: true });
  const input = await parseJsonBody(request, inviteMemberBodySchema);
  const member = await inviteMember(access, { userId: auth.userId, name: auth.name }, input, getClientInfo(request));
  return created(member, `/api/v1/tenants/${tenantId}/members/${member.id}`);
});
