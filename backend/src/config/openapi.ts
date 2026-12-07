import { healthRoutes } from "@/modules/health/health.openapi";
import { buildOpenApiDocument, type RouteDoc } from "@/shared/http/openapi";

import { getEnv } from "./env";

/** Rotas documentadas — cada fase acrescenta as rotas dos seus módulos. */
export const openApiRoutes: readonly RouteDoc[] = [...healthRoutes];

let cachedDocument: ReturnType<typeof buildOpenApiDocument> | undefined;

export function getOpenApiDocument() {
  cachedDocument ??= buildOpenApiDocument(
    {
      title: "Food Commerce API",
      version: process.env.APP_VERSION ?? "dev",
      description:
        "API REST multi-tenant do Food Commerce. Respostas no envelope `{ data, meta? }`; erros em `{ error: { code, message, details?, requestId } }`. Valores monetários são strings decimais (\"29.90\").",
      serverUrl: getEnv().BACKEND_URL,
      tags: [{ name: "Health", description: "Monitoramento do serviço" }],
    },
    openApiRoutes,
  );
  return cachedDocument;
}
