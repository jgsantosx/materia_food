import { auditListQuerySchema, auditLogSchema } from "@/modules/audit/audit.schemas";
import { createStoreBodySchema, storeSchema } from "@/modules/stores/stores.schemas";
import { dataEnvelope, pageEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";
import { paginationQuerySchema } from "@/shared/http/pagination";

import { createTenantBodySchema, onboardingResultSchema, tenantParamsSchema, tenantSchema, updateTenantBodySchema } from "./tenants.schemas";

const tags = ["Empresas"];

export const tenantRoutes: RouteDoc[] = [
  {
    method: "post",
    path: "/api/v1/tenants",
    operationId: "createTenant",
    summary: "Criar minha empresa (onboarding)",
    description: "Cria a empresa, a primeira loja (em rascunho) e o vínculo OWNER do usuário logado. Limite de 5 por dia por usuário.",
    tags,
    security: "session",
    request: { body: createTenantBodySchema },
    responses: {
      201: { description: "Empresa criada.", schema: dataEnvelope(onboardingResultSchema) },
      ...errors.validation,
      ...errors.unauthenticated,
      ...errors.conflict,
      ...errors.rateLimited,
    },
  },
  {
    method: "get",
    path: "/api/v1/tenants/{tenantId}",
    operationId: "getTenant",
    summary: "Dados da empresa",
    description: "Qualquer membro ativo. O CPF/CNPJ só aparece para quem tem `tenant.manage`.",
    tags,
    security: "session",
    request: { params: tenantParamsSchema },
    responses: { 200: { description: "Empresa.", schema: dataEnvelope(tenantSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "patch",
    path: "/api/v1/tenants/{tenantId}",
    operationId: "updateTenant",
    summary: "Editar dados da empresa",
    description: "Permissão `tenant.manage` (OWNER).",
    tags,
    security: "session",
    request: { params: tenantParamsSchema, body: updateTenantBodySchema },
    responses: {
      200: { description: "Empresa atualizada.", schema: dataEnvelope(tenantSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.conflict,
    },
  },
  {
    method: "get",
    path: "/api/v1/tenants/{tenantId}/stores",
    operationId: "listTenantStores",
    summary: "Lojas da empresa",
    description: "Membros restritos a uma unidade veem apenas a própria loja.",
    tags: ["Lojas"],
    security: "session",
    request: { params: tenantParamsSchema, query: paginationQuerySchema },
    responses: { 200: { description: "Lojas.", schema: pageEnvelope(storeSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "post",
    path: "/api/v1/tenants/{tenantId}/stores",
    operationId: "createStore",
    summary: "Criar loja/unidade",
    description: "Permissão `stores.create` (OWNER, com acesso à empresa inteira). A loja nasce em rascunho (DRAFT).",
    tags: ["Lojas"],
    security: "session",
    request: { params: tenantParamsSchema, body: createStoreBodySchema },
    responses: {
      201: { description: "Loja criada.", schema: dataEnvelope(storeSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.conflict,
    },
  },
  {
    method: "get",
    path: "/api/v1/tenants/{tenantId}/audit-logs",
    operationId: "listTenantAuditLogs",
    summary: "Auditoria da empresa",
    description: "Permissão `audit.read` (OWNER). Mais recentes primeiro.",
    tags: ["Auditoria"],
    security: "session",
    request: { params: tenantParamsSchema, query: auditListQuerySchema },
    responses: { 200: { description: "Registros.", schema: pageEnvelope(auditLogSchema) }, ...errors.validation, ...authenticatedErrors, ...errors.notFound },
  },
];
