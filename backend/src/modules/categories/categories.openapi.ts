import { storeParamsSchema } from "@/modules/stores/stores.schemas";
import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";
import { z } from "@/shared/validators/zod";

import {
  categoryParamsSchema,
  categorySchema,
  createCategoryBodySchema,
  reorderCategoriesBodySchema,
  updateCategoryBodySchema,
} from "./categories.schemas";

const tags = ["Catálogo"];
const base = "/api/v1/stores/{storeId}/categories";
const one = dataEnvelope(categorySchema);
const manage = "Permissão `catalog.manage` (OWNER, MANAGER).";

export const categoryRoutes: RouteDoc[] = [
  {
    method: "get",
    path: base,
    operationId: "listCategories",
    summary: "Listar categorias",
    description: "Todas as categorias (ativas e inativas) na ordem do cardápio, com a contagem de produtos. Permissão `store.read`.",
    tags,
    security: "session",
    request: { params: storeParamsSchema },
    responses: { 200: { description: "Categorias.", schema: dataEnvelope(z.array(categorySchema)) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "post",
    path: base,
    operationId: "createCategory",
    summary: "Criar categoria",
    description: `${manage} Entra no fim da lista. Limite de 200 por loja (CATALOG_LIMIT_REACHED).`,
    tags,
    security: "session",
    request: { params: storeParamsSchema, body: createCategoryBodySchema },
    responses: { 201: { description: "Criada.", schema: one }, ...errors.validation, ...authenticatedErrors, ...errors.notFound, ...errors.businessRule },
  },
  {
    method: "put",
    path: `${base}/order`,
    operationId: "reorderCategories",
    summary: "Reordenar categorias",
    description: `${manage} Envie TODOS os IDs atuais na nova ordem (ORDER_MISMATCH caso contrário).`,
    tags,
    security: "session",
    request: { params: storeParamsSchema, body: reorderCategoriesBodySchema },
    responses: {
      200: { description: "Categorias na nova ordem.", schema: dataEnvelope(z.array(categorySchema)) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.businessRule,
    },
  },
  {
    method: "get",
    path: `${base}/{categoryId}`,
    operationId: "getCategory",
    summary: "Detalhar categoria",
    description: "Permissão `store.read`.",
    tags,
    security: "session",
    request: { params: categoryParamsSchema },
    responses: { 200: { description: "Categoria.", schema: one }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "patch",
    path: `${base}/{categoryId}`,
    operationId: "updateCategory",
    summary: "Editar categoria",
    description: `${manage} Nome, descrição e ativação (categoria inativa some do cardápio).`,
    tags,
    security: "session",
    request: { params: categoryParamsSchema, body: updateCategoryBodySchema },
    responses: { 200: { description: "Atualizada.", schema: one }, ...errors.validation, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "delete",
    path: `${base}/{categoryId}`,
    operationId: "deleteCategory",
    summary: "Excluir categoria",
    description: `${manage} Exclusão lógica. Só categorias sem produtos (409 CATEGORY_NOT_EMPTY).`,
    tags,
    security: "session",
    request: { params: categoryParamsSchema },
    responses: { 204: { description: "Excluída." }, ...authenticatedErrors, ...errors.notFound, ...errors.conflict },
  },
  {
    method: "put",
    path: `${base}/{categoryId}/image`,
    operationId: "setCategoryImage",
    summary: "Enviar imagem da categoria",
    description: `${manage} JPEG, PNG ou WebP até 8 MB, mínimo 200×200 px. Convertida para WebP sem metadados (INVALID_IMAGE se não for uma imagem válida). Limite de 200 envios por hora por loja.`,
    tags,
    security: "session",
    request: { params: categoryParamsSchema, upload: {} },
    responses: {
      200: { description: "Categoria com a nova imagem.", schema: one },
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
    path: `${base}/{categoryId}/image`,
    operationId: "removeCategoryImage",
    summary: "Remover imagem da categoria",
    description: manage,
    tags,
    security: "session",
    request: { params: categoryParamsSchema },
    responses: { 200: { description: "Categoria sem imagem.", schema: one }, ...authenticatedErrors, ...errors.notFound },
  },
];
