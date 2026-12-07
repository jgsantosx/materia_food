import { auditListQuerySchema, auditLogSchema } from "@/modules/audit/audit.schemas";
import { memberSchema } from "@/modules/members/members.schemas";
import { platformUpdateStoreBodySchema, storeParamsSchema, storeSchema } from "@/modules/stores/stores.schemas";
import { tenantParamsSchema, tenantSchema } from "@/modules/tenants/tenants.schemas";
import { dataEnvelope, pageEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";
import { z } from "@/shared/validators/zod";

import {
  listTenantsQuerySchema,
  platformCreateTenantBodySchema,
  platformTenantDetailsSchema,
  platformTenantSchema,
  platformUpdateTenantBodySchema,
} from "./platform.schemas";

const tags = ["Plataforma"];

export const platformRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/platform/tenants",
    operationId: "platformListTenants",
    summary: "Listar empresas",
    description: "SUPER_ADMIN (`platform.tenants.manage`). Ordenação: `sort=-createdAt` (padrão) ou `name`.",
    tags,
    security: "session",
    request: { query: listTenantsQuerySchema },
    responses: { 200: { description: "Empresas.", schema: pageEnvelope(platformTenantSchema) }, ...errors.validation, ...authenticatedErrors },
  },
  {
    method: "post",
    path: "/api/v1/platform/tenants",
    operationId: "platformCreateTenant",
    summary: "Criar empresa e convidar o proprietário",
    tags,
    security: "session",
    request: { body: platformCreateTenantBodySchema },
    responses: {
      201: {
        description: "Empresa criada.",
        schema: dataEnvelope(z.object({ tenant: tenantSchema, store: storeSchema, owner: memberSchema })),
      },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.conflict,
      ...errors.businessRule,
    },
  },
  {
    method: "get",
    path: "/api/v1/platform/tenants/{tenantId}",
    operationId: "platformGetTenant",
    summary: "Detalhes da empresa",
    tags,
    security: "session",
    request: { params: tenantParamsSchema },
    responses: { 200: { description: "Empresa.", schema: dataEnvelope(platformTenantDetailsSchema) }, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "patch",
    path: "/api/v1/platform/tenants/{tenantId}",
    operationId: "platformUpdateTenant",
    summary: "Editar ou suspender empresa",
    description: "SUSPENDED/CANCELED bloqueiam o acesso da equipe (TENANT_INACTIVE) na próxima requisição.",
    tags,
    security: "session",
    request: { params: tenantParamsSchema, body: platformUpdateTenantBodySchema },
    responses: {
      200: { description: "Empresa atualizada.", schema: dataEnvelope(tenantSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.conflict,
    },
  },
  {
    method: "patch",
    path: "/api/v1/platform/stores/{storeId}",
    operationId: "platformSetStoreStatus",
    summary: "Alterar status de uma loja",
    description: "SUPER_ADMIN (`platform.stores.manage`). Único caminho para DISABLED.",
    tags,
    security: "session",
    request: { params: storeParamsSchema, body: platformUpdateStoreBodySchema },
    responses: { 200: { description: "Loja atualizada.", schema: dataEnvelope(storeSchema) }, ...errors.validation, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "get",
    path: "/api/v1/platform/audit-logs",
    operationId: "platformListAuditLogs",
    summary: "Auditoria da plataforma",
    description: "Registros sem empresa (cadastros, logins, trocas de senha). A auditoria de cada empresa fica isolada pelo RLS.",
    tags,
    security: "session",
    request: { query: auditListQuerySchema },
    responses: { 200: { description: "Registros.", schema: pageEnvelope(auditLogSchema) }, ...errors.validation, ...authenticatedErrors },
  },
];
