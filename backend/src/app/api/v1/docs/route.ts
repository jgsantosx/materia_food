import { getEnv } from "@/config/env";
import { renderSwaggerUi } from "@/modules/docs/swagger-ui";
import { NotFoundError } from "@/shared/errors";
import { apiHandler } from "@/shared/http/api-handler";

/** GET /api/v1/docs — Swagger UI (habilitada por API_DOCS_ENABLED; desligada por padrão em produção). */
export const GET = apiHandler(() => {
  if (!getEnv().API_DOCS_ENABLED) throw new NotFoundError("Rota não encontrada.");
  const page = renderSwaggerUi("/api/v1/openapi.json");
  return new Response(page.html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": page.contentSecurityPolicy,
    },
  });
});
