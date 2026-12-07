import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { dataEnvelope, pageEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";

import { customerDetailSchema, customerParamsSchema, customerSummarySchema, listCustomersQuerySchema } from "./customers.schemas";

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
];
