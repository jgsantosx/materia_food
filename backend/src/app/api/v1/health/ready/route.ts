import { getReadiness } from "@/modules/health/health.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";

/** GET /api/v1/health/ready — readiness: PostgreSQL (obrigatório) e Redis (opcional). */
export const GET = apiHandler(async () => {
  const report = await getReadiness();
  return ok(report, { status: report.status === "unavailable" ? 503 : 200 });
});
