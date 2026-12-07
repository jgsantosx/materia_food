import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";

import { storeParamsSchema, storeSchema, updateStoreBodySchema } from "./stores.schemas";

const tags = ["Lojas"];

export const storeRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/stores/{storeId}",
    operationId: "getStore",
    summary: "Dados da loja",
    description: "Permissão `store.read` (toda a equipe com acesso à loja).",
    tags,
    security: "session",
    request: { params: storeParamsSchema },
    responses: { 200: { description: "Loja.", schema: dataEnvelope(storeSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "patch",
    path: "/api/v1/stores/{storeId}",
    operationId: "updateStore",
    summary: "Editar loja",
    description:
      "Permissão `store.settings.manage` (OWNER, MANAGER). Status permitidos: DRAFT, ACTIVE, PAUSED. Loja desativada pela plataforma não muda de status (STORE_DISABLED).",
    tags,
    security: "session",
    request: { params: storeParamsSchema, body: updateStoreBodySchema },
    responses: {
      200: { description: "Loja atualizada.", schema: dataEnvelope(storeSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.conflict,
      ...errors.businessRule,
    },
  },
];
