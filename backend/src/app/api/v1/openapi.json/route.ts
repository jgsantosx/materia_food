import { getEnv } from "@/config/env";
import { getOpenApiDocument } from "@/config/openapi";
import { NotFoundError } from "@/shared/errors";
import { apiHandler } from "@/shared/http/api-handler";

/** GET /api/v1/openapi.json — especificação OpenAPI 3.1 (habilitada por API_DOCS_ENABLED). */
export const GET = apiHandler(() => {
  if (!getEnv().API_DOCS_ENABLED) throw new NotFoundError("Rota não encontrada.");
  return Response.json(getOpenApiDocument());
});
