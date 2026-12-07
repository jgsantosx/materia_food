import { staffOrderSchema } from "@/modules/orders/orders.schemas";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";
import { z } from "@/shared/validators/zod";

import {
  assignCourierBodySchema,
  courierCandidateSchema,
  courierParamsSchema,
  courierSchema,
  createCourierBodySchema,
  orderCourierParamsSchema,
  updateCourierBodySchema,
} from "./couriers.schemas";

const tags = ["Entrega"];

export const courierRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/couriers",
    operationId: "listCouriers",
    summary: "Entregadores",
    description: "Permissão `delivery.manage`. Entregadores são da empresa (valem para todas as lojas).",
    tags,
    security: "session",
    request: { params: storeParamsSchema },
    responses: { 200: { description: "Entregadores.", schema: dataEnvelope(z.array(courierSchema)) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "post",
    path: "/api/v1/stores/{storeId}/couriers",
    operationId: "createCourier",
    summary: "Cadastrar entregador",
    description:
      "Permissão `delivery.manage`. `userId` opcional: membro com papel Entregador (422 `COURIER_USER_INVALID`; 409 `COURIER_USER_TAKEN` se já vinculado). Vinculado, o membro vê só as próprias entregas.",
    tags,
    security: "session",
    request: { params: storeParamsSchema, body: createCourierBodySchema },
    responses: {
      201: { description: "Entregador cadastrado.", schema: dataEnvelope(courierSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.conflict,
      ...errors.businessRule,
    },
  },
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/couriers/candidates",
    operationId: "listCourierCandidates",
    summary: "Membros que podem ser vinculados a um entregador",
    description: "Permissão `delivery.manage`. Só id e nome de membros com papel Entregador que alcançam esta loja.",
    tags,
    security: "session",
    request: { params: storeParamsSchema },
    responses: { 200: { description: "Membros.", schema: dataEnvelope(z.array(courierCandidateSchema)) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "patch",
    path: "/api/v1/stores/{storeId}/couriers/{courierId}",
    operationId: "updateCourier",
    summary: "Alterar entregador",
    tags,
    security: "session",
    request: { params: courierParamsSchema, body: updateCourierBodySchema },
    responses: {
      200: { description: "Entregador atualizado.", schema: dataEnvelope(courierSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.conflict,
      ...errors.businessRule,
    },
  },
  {
    method: "delete",
    path: "/api/v1/stores/{storeId}/couriers/{courierId}",
    operationId: "deleteCourier",
    summary: "Remover entregador",
    description: "Permissão `delivery.manage`. Com entrega em andamento → 409 `COURIER_BUSY`.",
    tags,
    security: "session",
    request: { params: courierParamsSchema },
    responses: { 204: { description: "Removido." }, ...authenticatedErrors, ...errors.notFound, ...errors.conflict },
  },
  {
    method: "put",
    path: "/api/v1/stores/{storeId}/orders/{orderId}/courier",
    operationId: "assignCourier",
    summary: "Atribuir entregador ao pedido",
    description:
      "Permissão `delivery.manage`. Só pedidos de entrega, antes de sair para entrega (422 `ASSIGNMENT_NOT_ALLOWED`); entregador inativo → 422 `COURIER_UNAVAILABLE`. `courierId: null` remove. Sair para entrega sem entregador → 409 `COURIER_REQUIRED`.",
    tags,
    security: "session",
    request: { params: orderCourierParamsSchema, body: assignCourierBodySchema },
    responses: {
      200: { description: "Pedido atualizado.", schema: dataEnvelope(staffOrderSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.businessRule,
    },
  },
];
