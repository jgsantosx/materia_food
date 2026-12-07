import { getLiveness } from "@/modules/health/health.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";

/** GET /api/v1/health — liveness (usado pelo healthcheck do container). */
export const GET = apiHandler(() => ok(getLiveness()));
