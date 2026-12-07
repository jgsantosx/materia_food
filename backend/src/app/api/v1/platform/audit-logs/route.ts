import { requirePlatformAccess } from "@/modules/access/access.service";
import { auditListQuerySchema } from "@/modules/audit/audit.schemas";
import { listPlatformAuditLogs } from "@/modules/audit/audit.service";
import { requireSession } from "@/modules/auth/request-auth";
import { apiHandler } from "@/shared/http/api-handler";
import { paginated } from "@/shared/http/api-response";
import { parseQuery } from "@/shared/http/request";

/** GET /api/v1/platform/audit-logs — auditoria de plataforma (login, cadastro, ações sem tenant). */
export const GET = apiHandler(async (request) => {
  const auth = await requireSession(request);
  await requirePlatformAccess(auth, "platform.audit.read");
  const { items, meta } = await listPlatformAuditLogs(parseQuery(request, auditListQuerySchema));
  return paginated(items, meta);
});
