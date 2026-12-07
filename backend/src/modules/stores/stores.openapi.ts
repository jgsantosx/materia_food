import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";

import {
  brandingParamsSchema,
  storeParamsSchema,
  storeSchema,
  storeSettingsSchema,
  updateStoreBodySchema,
  updateStoreSettingsBodySchema,
} from "./stores.schemas";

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
  {
    method: "put",
    path: "/api/v1/stores/{storeId}/branding/{image}",
    operationId: "setStoreBrandingImage",
    summary: "Enviar logo ou banner da loja",
    description:
      "Permissão `store.settings.manage`. `image` = `logo` (até 512 px) ou `banner` (até 1600 px). JPEG, PNG ou WebP até 8 MB, mínimo 200×200 px; convertido para WebP sem metadados.",
    tags,
    security: "session",
    request: { params: brandingParamsSchema, upload: {} },
    responses: {
      200: { description: "Loja com a nova imagem.", schema: dataEnvelope(storeSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.payloadTooLarge,
      ...errors.unsupportedMediaType,
      ...errors.businessRule,
      ...errors.rateLimited,
    },
  },
  {
    method: "delete",
    path: "/api/v1/stores/{storeId}/branding/{image}",
    operationId: "removeStoreBrandingImage",
    summary: "Remover logo ou banner",
    description: "Permissão `store.settings.manage`.",
    tags,
    security: "session",
    request: { params: brandingParamsSchema },
    responses: { 200: { description: "Loja atualizada.", schema: dataEnvelope(storeSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/settings",
    operationId: "getStoreSettings",
    summary: "Configurações de pedidos",
    description: "Permissão `store.read`. `warnings` lista configurações que bloqueiam parte dos pedidos (ex.: entrega sem zona ativa).",
    tags,
    security: "session",
    request: { params: storeParamsSchema },
    responses: { 200: { description: "Configurações.", schema: dataEnvelope(storeSettingsSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "patch",
    path: "/api/v1/stores/{storeId}/settings",
    operationId: "updateStoreSettings",
    summary: "Alterar configurações de pedidos",
    description:
      "Permissão `store.settings.manage`. Pausa de pedidos, entrega/retirada (ao menos uma: 422 `FULFILLMENT_REQUIRED`), modo da taxa (bairro ou distância), pedido mínimo, tempo de preparo, aceite automático, formas de pagamento presenciais e instruções de retirada.",
    tags,
    security: "session",
    request: { params: storeParamsSchema, body: updateStoreSettingsBodySchema },
    responses: {
      200: { description: "Configurações atualizadas.", schema: dataEnvelope(storeSettingsSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.businessRule,
    },
  },
];
