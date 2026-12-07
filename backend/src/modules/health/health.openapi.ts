import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";

import { livenessSchema, readinessSchema } from "./health.schemas";

export const healthRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/health",
    operationId: "getLiveness",
    summary: "Liveness",
    description: "Indica que o processo está respondendo. Não consulta dependências.",
    tags: ["Health"],
    responses: {
      200: { description: "Processo ativo.", schema: dataEnvelope(livenessSchema) },
    },
  },
  {
    method: "get",
    path: "/api/v1/health/ready",
    operationId: "getReadiness",
    summary: "Readiness",
    description:
      "Verifica PostgreSQL e Redis. Banco indisponível → 503. Redis indisponível → 200 com status `degraded` (Redis é opcional).",
    tags: ["Health"],
    responses: {
      200: { description: "Pronto (ok ou degraded).", schema: dataEnvelope(readinessSchema) },
      503: { description: "Banco de dados indisponível." },
    },
  },
];
