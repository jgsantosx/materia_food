import { publicStoreParamsSchema } from "@/modules/stores/stores.schemas";
import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { errors } from "@/shared/http/openapi-responses";
import { z } from "@/shared/validators/zod";

import { publicMenuSchema } from "./catalog.schemas";

const tags = ["Cardápio público"];

export const publicCatalogRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/public/stores/{slug}/menu",
    operationId: "getPublicMenu",
    summary: "Cardápio público da loja",
    description:
      "Sem autenticação. Só lojas ACTIVE ou PAUSED de empresas ativas; as demais respondem 404. Categorias inativas, categorias vazias, grupos inativos e itens excluídos não aparecem. Produtos esgotados aparecem com `isAvailable: false`. Não expõe SKU nem estoque. Envia `ETag`; com `If-None-Match` igual responde 304. Os preços são informativos: o pedido é sempre recalculado no servidor.",
    tags,
    request: { params: publicStoreParamsSchema, headers: z.object({ "if-none-match": z.string().optional() }) },
    responses: {
      200: { description: "Cardápio.", schema: dataEnvelope(publicMenuSchema), headers: { ETag: "Versão do conteúdo" } },
      304: { description: "Não mudou desde o ETag enviado." },
      ...errors.validation,
      ...errors.notFound,
    },
  },
  {
    method: "get",
    path: "/api/v1/public/media/{key}",
    operationId: "getPublicMedia",
    summary: "Imagem do catálogo",
    description:
      "Imagens WebP regravadas pelo servidor (sem metadados). URLs vêm das respostas da API; o sufixo `.sm.webp` é a miniatura. Cache imutável de 1 ano.",
    tags,
    request: { params: z.object({ key: z.string().meta({ example: "stores/{storeId}/products/{uuid}.webp" }) }) },
    responses: { 200: { description: "Imagem.", binary: "image/webp" }, ...errors.notFound },
  },
];
