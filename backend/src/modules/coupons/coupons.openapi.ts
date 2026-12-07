import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";
import { z } from "@/shared/validators/zod";

import { couponParamsSchema, couponSchema, createCouponBodySchema, updateCouponBodySchema } from "./coupons.schemas";

const tags = ["Cupons"];

export const couponRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/coupons",
    operationId: "listCoupons",
    summary: "Cupons da loja",
    description: "Permissão `coupons.manage`. `state` é calculado agora: ACTIVE, SCHEDULED, EXPIRED, EXHAUSTED ou INACTIVE.",
    tags,
    security: "session",
    request: { params: storeParamsSchema },
    responses: { 200: { description: "Cupons.", schema: dataEnvelope(z.array(couponSchema)) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "post",
    path: "/api/v1/stores/{storeId}/coupons",
    operationId: "createCoupon",
    summary: "Criar cupom",
    description:
      "Permissão `coupons.manage`. Percentual (1–100, teto opcional) ou valor fixo; valor mínimo do pedido (subtotal, sem entrega); vigência; limite total e por cliente; escopo ORDER (pedido inteiro) ou ITEMS (produtos/categorias desta loja). Código único por loja (409 `COUPON_CODE_TAKEN`). Toda validação de uso acontece no checkout, no servidor.",
    tags,
    security: "session",
    request: { params: storeParamsSchema, body: createCouponBodySchema },
    responses: {
      201: { description: "Cupom criado.", schema: dataEnvelope(couponSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      409: { description: "COUPON_CODE_TAKEN." },
      ...errors.businessRule,
    },
  },
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/coupons/{couponId}",
    operationId: "getCoupon",
    summary: "Cupom",
    tags,
    security: "session",
    request: { params: couponParamsSchema },
    responses: { 200: { description: "Cupom.", schema: dataEnvelope(couponSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "patch",
    path: "/api/v1/stores/{storeId}/coupons/{couponId}",
    operationId: "updateCoupon",
    summary: "Alterar, ativar ou desativar cupom",
    description: "Permissão `coupons.manage`. O limite total não pode ficar abaixo dos usos já feitos (422 `COUPON_LIMIT_BELOW_USAGE`).",
    tags,
    security: "session",
    request: { params: couponParamsSchema, body: updateCouponBodySchema },
    responses: {
      200: { description: "Cupom atualizado.", schema: dataEnvelope(couponSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      409: { description: "COUPON_CODE_TAKEN." },
      ...errors.businessRule,
    },
  },
  {
    method: "delete",
    path: "/api/v1/stores/{storeId}/coupons/{couponId}",
    operationId: "deleteCoupon",
    summary: "Excluir cupom",
    description: "Permissão `coupons.manage`. Sem pedidos: apagado (o código fica livre). Com pedidos: arquivado e desativado (`archived: true`), os pedidos mantêm o código.",
    tags,
    security: "session",
    request: { params: couponParamsSchema },
    responses: {
      200: { description: "Excluído.", schema: dataEnvelope(z.object({ deleted: z.literal(true), archived: z.boolean() })) },
      ...authenticatedErrors,
      ...errors.notFound,
    },
  },
];
