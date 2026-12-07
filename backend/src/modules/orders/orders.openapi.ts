import { addCartItemBodySchema, cartSchema, publicCartItemParamsSchema, publicCartParamsSchema, updateCartItemBodySchema } from "@/modules/carts/carts.schemas";
import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { dataEnvelope, pageEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";
import { z } from "@/shared/validators/zod";

import { checkoutBodySchema, checkoutPreviewBodySchema, checkoutPreviewSchema } from "./checkout.schemas";
import {
  cancelOrderBodySchema,
  changeOrderStatusBodySchema,
  listOrdersQuerySchema,
  orderListItemSchema,
  orderParamsSchema,
  orderTrackingSchema,
  placedOrderSchema,
  staffOrderSchema,
  trackOrderBodySchema,
} from "./orders.schemas";

const publicTags = ["Carrinho e pedido (loja virtual)"];
const staffTags = ["Pedidos"];

const guestNote =
  "Sem login: usa a sessão de visitante (cookie HttpOnly `fc_guest`, criado no primeiro item adicionado). O carrinho é por loja e é sempre revalidado com o catálogo atual.";

export const publicOrderRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/public/stores/{slug}/cart",
    operationId: "getCart",
    summary: "Carrinho do visitante",
    description: `${guestNote} Cada item traz o preço atual, \`previousUnitPrice\` se o preço mudou e \`issues\` (esgotado, adicional indisponível, estoque insuficiente…).`,
    tags: publicTags,
    request: { params: publicCartParamsSchema },
    responses: { 200: { description: "Carrinho (vazio se não houver sessão).", schema: dataEnvelope(cartSchema) }, ...errors.validation, ...errors.notFound },
  },
  {
    method: "delete",
    path: "/api/v1/public/stores/{slug}/cart",
    operationId: "clearCart",
    summary: "Esvaziar o carrinho",
    tags: publicTags,
    request: { params: publicCartParamsSchema },
    responses: { 200: { description: "Carrinho vazio.", schema: dataEnvelope(cartSchema) }, ...errors.notFound, ...errors.forbidden },
  },
  {
    method: "post",
    path: "/api/v1/public/stores/{slug}/cart/items",
    operationId: "addCartItem",
    summary: "Adicionar item ao carrinho",
    description: `${guestNote} Envie só IDs e quantidades: produto, adicionais (\`options\`: optionId + quantity) e observação. Regras validadas no servidor: produto disponível, adicionais de grupos vinculados e ativos, mínimo/máximo por grupo, quantidade máxima da opção e estoque. Item idêntico (mesmos adicionais e observação) soma a quantidade. 422 \`CART_ITEM_INVALID\` (com \`details.issues\`), \`INSUFFICIENT_STOCK\` ou \`CART_LIMIT_REACHED\`.`,
    tags: publicTags,
    request: { params: publicCartParamsSchema, body: addCartItemBodySchema },
    responses: {
      200: { description: "Carrinho atualizado.", schema: dataEnvelope(cartSchema), headers: { "Set-Cookie": "Sessão de visitante, quando criada ou renovada" } },
      ...errors.validation,
      ...errors.forbidden,
      ...errors.notFound,
      ...errors.businessRule,
      ...errors.rateLimited,
    },
  },
  {
    method: "patch",
    path: "/api/v1/public/stores/{slug}/cart/items/{itemId}",
    operationId: "updateCartItem",
    summary: "Alterar item do carrinho",
    description: "Quantidade, adicionais (lista completa) ou observação. Mesmas validações da inclusão.",
    tags: publicTags,
    request: { params: publicCartItemParamsSchema, body: updateCartItemBodySchema },
    responses: { 200: { description: "Carrinho atualizado.", schema: dataEnvelope(cartSchema) }, ...errors.validation, ...errors.forbidden, ...errors.notFound, ...errors.businessRule, ...errors.rateLimited },
  },
  {
    method: "delete",
    path: "/api/v1/public/stores/{slug}/cart/items/{itemId}",
    operationId: "removeCartItem",
    summary: "Remover item do carrinho",
    tags: publicTags,
    request: { params: publicCartItemParamsSchema },
    responses: { 200: { description: "Carrinho atualizado.", schema: dataEnvelope(cartSchema) }, ...errors.forbidden, ...errors.notFound, ...errors.rateLimited },
  },
  {
    method: "post",
    path: "/api/v1/public/stores/{slug}/checkout/preview",
    operationId: "previewCheckout",
    summary: "Revisão do pedido (valores do servidor)",
    description:
      "Calcula subtotal, taxa de entrega (zona por bairro ou raio), total, prazo e lista os impedimentos (`issues`: STORE_CLOSED, CART_EMPTY, CART_INVALID, FULFILLMENT_UNAVAILABLE, OUT_OF_DELIVERY_AREA, LOCATION_REQUIRED, MINIMUM_ORDER_NOT_MET, PAYMENT_METHOD_UNAVAILABLE, CHANGE_TOO_LOW). Não cria nada. O `total` daqui é o `expectedTotal` do pedido.",
    tags: publicTags,
    request: { params: publicCartParamsSchema, body: checkoutPreviewBodySchema },
    responses: { 200: { description: "Valores e impedimentos.", schema: dataEnvelope(checkoutPreviewSchema) }, ...errors.validation, ...errors.forbidden, ...errors.notFound, ...errors.rateLimited },
  },
  {
    method: "post",
    path: "/api/v1/public/stores/{slug}/orders",
    operationId: "placeOrder",
    summary: "Fechar o pedido (guest checkout)",
    description:
      "Cria o pedido a partir do carrinho da sessão de visitante — sem conta. **Header `Idempotency-Key` obrigatório** (16–100 caracteres; gere um por tentativa de confirmação): repetir a mesma chave e o mesmo corpo devolve o mesmo pedido e o mesmo token (200 + `Idempotent-Replayed: true`); a mesma chave com outro corpo → 409 `IDEMPOTENCY_KEY_REUSED`. Todos os valores são recalculados no servidor; se o total calculado diferir de `expectedTotal` → 409 `TOTAL_CHANGED` (com os valores novos em `details`). Impedimentos → 422 com o código do primeiro e a lista em `details.issues`. Pagamento: só presencial nesta versão (CASH, CARD_IN_PERSON, PIX_IN_PERSON). O `trackingToken` é a chave do acompanhamento: guarde-o.",
    tags: publicTags,
    request: {
      params: publicCartParamsSchema,
      headers: z.object({ "idempotency-key": z.string().meta({ example: "8b1f0c2e-4d7a-4c55-9a51-2f7c4b8e1d33" }) }),
      body: checkoutBodySchema,
    },
    responses: {
      201: { description: "Pedido criado.", schema: dataEnvelope(placedOrderSchema) },
      200: { description: "Repetição idempotente: o pedido já criado com esta chave.", schema: dataEnvelope(placedOrderSchema), headers: { "Idempotent-Replayed": "true" } },
      ...errors.validation,
      ...errors.forbidden,
      ...errors.notFound,
      409: { description: "TOTAL_CHANGED, IDEMPOTENCY_KEY_REUSED." },
      ...errors.businessRule,
      ...errors.rateLimited,
    },
  },
  {
    method: "post",
    path: "/api/v1/public/stores/{slug}/orders/track",
    operationId: "trackOrder",
    summary: "Acompanhar pedido pelo token",
    description:
      "O token vai no corpo (não na URL) para não aparecer em logs nem no Referer. Não devolve telefone, nome completo nem endereço (só bairro/cidade da entrega). Token inválido ou de outra loja → 404.",
    tags: publicTags,
    request: { params: publicCartParamsSchema, body: trackOrderBodySchema },
    responses: { 200: { description: "Andamento do pedido.", schema: dataEnvelope(orderTrackingSchema) }, ...errors.validation, ...errors.forbidden, ...errors.notFound, ...errors.rateLimited },
  },
  {
    method: "post",
    path: "/api/v1/public/stores/{slug}/orders/cancel",
    operationId: "cancelOrderByCustomer",
    summary: "Cancelar pedido (cliente)",
    description: "Permitido só antes de a loja aceitar (PLACED ou PENDING_PAYMENT); depois disso 409 `INVALID_STATUS_TRANSITION`. Devolve o estoque.",
    tags: publicTags,
    request: { params: publicCartParamsSchema, body: cancelOrderBodySchema },
    responses: {
      200: { description: "Pedido cancelado.", schema: dataEnvelope(orderTrackingSchema) },
      ...errors.validation,
      ...errors.forbidden,
      ...errors.notFound,
      409: { description: "O pedido já foi aceito pela loja (INVALID_STATUS_TRANSITION)." },
      ...errors.rateLimited,
    },
  },
];

export const staffOrderRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/orders",
    operationId: "listOrders",
    summary: "Pedidos da loja",
    description:
      "Permissão `orders.read`. Filtros: `status` (`active`, `finished` ou lista separada por vírgula), `fulfillmentType`, `q` (número do pedido ou parte do nome), `from`/`to` (ISO-8601). Ordenação `-createdAt` (padrão) ou `number`. Cada pedido traz `allowedTransitions`: as próximas etapas que o membro logado pode aplicar. Entregador vê só pedidos atribuídos a ele.",
    tags: staffTags,
    security: "session",
    request: { params: storeParamsSchema, query: listOrdersQuerySchema },
    responses: { 200: { description: "Página de pedidos.", schema: pageEnvelope(orderListItemSchema) }, ...errors.validation, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/orders/{orderId}",
    operationId: "getOrder",
    summary: "Detalhe do pedido",
    description:
      "Permissão `orders.read`. Itens com adicionais (snapshot), valores, entrega, histórico de status (quem, quando, motivo) e pagamentos (`payments.read`). Telefone e endereço completo só para quem tem `customers.read` ou `orders.dispatch`.",
    tags: staffTags,
    security: "session",
    request: { params: orderParamsSchema },
    responses: { 200: { description: "Pedido.", schema: dataEnvelope(staffOrderSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "post",
    path: "/api/v1/stores/{storeId}/orders/{orderId}/status",
    operationId: "changeOrderStatus",
    summary: "Mudar a etapa do pedido",
    description:
      "Transições: PLACED→CONFIRMED/REJECTED (`orders.accept`); CONFIRMED→PREPARING→READY (`orders.prepare`); READY→OUT_FOR_DELIVERY (entrega) ou READY→DELIVERED (retirada), OUT_FOR_DELIVERY→DELIVERED (`orders.dispatch`); qualquer etapa não final→CANCELED (`orders.cancel`). REJECTED/CANCELED exigem `reason`. Envie `expectedVersion` (versão exibida): se outra pessoa alterou antes → 409 `ORDER_VERSION_CONFLICT`. Transição inválida → 409 `INVALID_STATUS_TRANSITION`. Ao concluir, o pagamento presencial é registrado como recebido; ao cancelar/recusar, o estoque volta.",
    tags: staffTags,
    security: "session",
    request: { params: orderParamsSchema, body: changeOrderStatusBodySchema },
    responses: {
      200: { description: "Pedido atualizado.", schema: dataEnvelope(staffOrderSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      409: { description: "INVALID_STATUS_TRANSITION ou ORDER_VERSION_CONFLICT." },
    },
  },
  {
    method: "get",
    path: "/api/v1/stores/{storeId}/events",
    operationId: "streamStoreEvents",
    summary: "Eventos da loja em tempo real (SSE)",
    description:
      "Permissão `orders.read`. `text/event-stream` com `order.created` e `order.updated` (`orderId`, `number`, `status`, `version` — sem dados do cliente); a tela busca o pedido pela API. O papel Entregador recebe só os pedidos atribuídos a ele. Keep-alive a cada 25 s; a conexão fecha após 15 min e o navegador reconecta (a sessão é conferida de novo). Até 8 conexões por usuário (429).",
    tags: staffTags,
    security: "session",
    request: { params: storeParamsSchema },
    responses: { 200: { description: "Fluxo SSE." }, ...authenticatedErrors, ...errors.notFound, ...errors.rateLimited },
  },
];
