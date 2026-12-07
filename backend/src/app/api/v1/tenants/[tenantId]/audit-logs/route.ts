import { requireTenantAccess } from "@/modules/access/access.service";
import { auditListQuerySchema } from "@/modules/audit/audit.schemas";
import { listTenantAuditLogs } from "@/modules/audit/audit.service";
import { requireSession } from "@/modules/auth/request-auth";
import { tenantParamsSchema } from "@/modules/tenants/tenants.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { paginated } from "@/shared/http/api-response";
import { parseParams, parseQuery } from "@/shared/http/request";

/** GET /api/v1/tenants/{tenantId}/audit-logs — trilha de auditoria da empresa (audit.read). */
export const GET = apiHandler<{ tenantId: string }>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { tenantId } = parseParams(params, tenantParamsSchema);
  await requireTenantAccess(auth, tenantId, { permission: "audit.read", tenantWide: true });
  const { items, meta } = await listTenantAuditLogs(tenantId, parseQuery(request, auditListQuerySchema));
  return paginated(items, meta);
});
