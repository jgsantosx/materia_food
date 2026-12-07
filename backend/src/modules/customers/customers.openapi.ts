import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { dataEnvelope, pageEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";
import { z } from "@/shared/validators/zod";

import { anonymizeCustomerBodySchema, customerDetailSchema, customerParamsSchema, customerSummarySchema, listCustomersQuerySchema } from "./customers.schemas";

const tags = ["Clientes"];

export const customerRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/customers",
    operationId: "listCustomers",
    summary: "Clientes da loja",
    description: "Permissão `customers.read`. Só clientes com pedido nesta loja. Busca `q` por nome ou parte do telefone (4+ dígitos).",
    tags,
    security: "session",
    request: { params: storeParamsSchema, query: listCustomersQuerySchema },
    responses: { 200: { description: "Página de clientes.", schema: pageEnvelope(customerSummarySchema) }, ...errors.validation, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/customers/{customerId}",
    operationId: "getCustomer",
    summary: "Cliente",
    description: "Permissão `customers.read`. Endereços usados nas entregas e os últimos 20 pedidos nesta loja.",
    tags,
    security: "session",
    request: { params: customerParamsSchema },
    responses: { 200: { description: "Cliente.", schema: dataEnvelope(customerDetailSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/customers/{customerId}/export",
    operationId: "exportCustomerData",
    summary: "Exportar dados do cliente (LGPD)",
    description: "Permissão `customers.manage` (proprietário). JSON com cadastro, endereços e pedidos do cliente em todas as lojas da empresa. Registrado na auditoria (sem os dados).",
    tags,
    security: "session",
    request: { params: customerParamsSchema },
    responses: { 200: { description: "Dados do titular (anexo JSON)." }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "post",
    path: "/api/v1/stores/{storeId}/customers/{customerId}/anonymize",
    operationId: "anonymizeCustomer",
    summary: "Anonimizar cliente (LGPD)",
    description:
      "Permissão `customers.manage` (proprietário). Irreversível: corpo `{ \"confirmation\": \"ANONIMIZAR\" }`. Remove nome, telefone, e-mail, endereços salvos, endereço exato e observações dos pedidos; mantém valores, itens, datas e bairro/cidade. Pedido em andamento → 409 `CUSTOMER_HAS_ACTIVE_ORDERS`; já anonimizado → 409 `CUSTOMER_ALREADY_ANONYMIZED`.",
    tags,
    security: "session",
    request: { params: customerParamsSchema, body: anonymizeCustomerBodySchema },
    responses: {
      200: { description: "Anonimizado.", schema: dataEnvelope(z.object({ anonymizedAt: z.iso.datetime(), orders: z.number().int() })) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.conflict,
    },
  },
];
