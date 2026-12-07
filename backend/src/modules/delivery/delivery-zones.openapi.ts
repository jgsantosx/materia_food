import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";
import { z } from "@/shared/validators/zod";

import { createDeliveryZoneBodySchema, deliveryZoneParamsSchema, deliveryZoneSchema, updateDeliveryZoneBodySchema } from "./delivery-zones.schemas";

const tags = ["Entrega"];

export const deliveryZoneRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/delivery-zones",
    operationId: "listDeliveryZones",
    summary: "Zonas de entrega",
    description: "Permissão `store.read`.",
    tags,
    security: "session",
    request: { params: storeParamsSchema },
    responses: { 200: { description: "Zonas.", schema: dataEnvelope(z.array(deliveryZoneSchema)) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "post",
    path: "/api/v1/stores/{storeId}/delivery-zones",
    operationId: "createDeliveryZone",
    summary: "Criar zona de entrega",
    description:
      "Permissão `delivery.manage`. `type` NEIGHBORHOOD (lista de bairros, cidade opcional) ou RADIUS (`maxDistanceKm`, exige coordenadas da loja). Taxa, pedido mínimo e frete grátis opcionais, prazo mínimo/máximo. Um bairro só pode estar em uma zona ativa (409 `NEIGHBORHOOD_CONFLICT`). O modo usado no checkout é `deliveryFeeMode` das configurações da loja.",
    tags,
    security: "session",
    request: { params: storeParamsSchema, body: createDeliveryZoneBodySchema },
    responses: {
      201: { description: "Zona criada.", schema: dataEnvelope(deliveryZoneSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      409: { description: "NEIGHBORHOOD_CONFLICT." },
      ...errors.businessRule,
    },
  },
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/delivery-zones/{zoneId}",
    operationId: "getDeliveryZone",
    summary: "Zona de entrega",
    description: "Permissão `store.read`.",
    tags,
    security: "session",
    request: { params: deliveryZoneParamsSchema },
    responses: { 200: { description: "Zona.", schema: dataEnvelope(deliveryZoneSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "patch",
    path: "/api/v1/stores/{storeId}/delivery-zones/{zoneId}",
    operationId: "updateDeliveryZone",
    summary: "Editar zona de entrega",
    description: "Permissão `delivery.manage`. O tipo não muda. Pedidos já feitos guardam a taxa cobrada.",
    tags,
    security: "session",
    request: { params: deliveryZoneParamsSchema, body: updateDeliveryZoneBodySchema },
    responses: {
      200: { description: "Zona atualizada.", schema: dataEnvelope(deliveryZoneSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      409: { description: "NEIGHBORHOOD_CONFLICT." },
    },
  },
  {
    method: "delete",
    path: "/api/v1/stores/{storeId}/delivery-zones/{zoneId}",
    operationId: "deleteDeliveryZone",
    summary: "Excluir zona de entrega",
    description: "Permissão `delivery.manage`. Exclusão lógica (entregas antigas continuam referenciando a zona).",
    tags,
    security: "session",
    request: { params: deliveryZoneParamsSchema },
    responses: { 204: { description: "Excluída." }, ...authenticatedErrors, ...errors.notFound },
  },
];
