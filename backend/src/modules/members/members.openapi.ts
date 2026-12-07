import { acceptedSchema } from "@/modules/auth/auth.schemas";
import { dataEnvelope, pageEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";

import {
  inviteMemberBodySchema,
  listMembersQuerySchema,
  memberParamsSchema,
  memberSchema,
  membersParamsSchema,
  updateMemberBodySchema,
} from "./members.schemas";

const tags = ["Equipe"];
const permission = "Permissão `store.members.manage` (OWNER, com acesso à empresa inteira).";

export const memberRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/tenants/{tenantId}/members",
    operationId: "listMembers",
    summary: "Listar equipe",
    description: permission,
    tags,
    security: "session",
    request: { params: membersParamsSchema, query: listMembersQuerySchema },
    responses: { 200: { description: "Membros.", schema: pageEnvelope(memberSchema) }, ...errors.validation, ...authenticatedErrors, ...errors.notFound },
  },
  {
    method: "post",
    path: "/api/v1/tenants/{tenantId}/members",
    operationId: "inviteMember",
    summary: "Convidar membro",
    description: `${permission} Conta existente com senha → vínculo ACTIVE e aviso por e-mail. Sem conta → vínculo INVITED e link para criar a senha (7 dias).`,
    tags,
    security: "session",
    request: { params: membersParamsSchema, body: inviteMemberBodySchema },
    responses: {
      201: { description: "Membro adicionado/convidado.", schema: dataEnvelope(memberSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.conflict,
      ...errors.businessRule,
      ...errors.rateLimited,
    },
  },
  {
    method: "patch",
    path: "/api/v1/tenants/{tenantId}/members/{membershipId}",
    operationId: "updateMember",
    summary: "Alterar papel/loja do membro",
    description: `${permission} OWNER nunca fica restrito a uma loja. A empresa sempre mantém ao menos um OWNER ativo (LAST_OWNER).`,
    tags,
    security: "session",
    request: { params: memberParamsSchema, body: updateMemberBodySchema },
    responses: {
      200: { description: "Membro atualizado.", schema: dataEnvelope(memberSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.businessRule,
    },
  },
  {
    method: "delete",
    path: "/api/v1/tenants/{tenantId}/members/{membershipId}",
    operationId: "revokeMember",
    summary: "Remover membro",
    description: `${permission} O acesso cai na próxima requisição. Idempotente.`,
    tags,
    security: "session",
    request: { params: memberParamsSchema },
    responses: { 204: { description: "Acesso removido." }, ...authenticatedErrors, ...errors.notFound, ...errors.businessRule },
  },
  {
    method: "post",
    path: "/api/v1/tenants/{tenantId}/members/{membershipId}/invitation",
    operationId: "resendInvitation",
    summary: "Reenviar convite",
    description: `${permission} Gera um link novo e invalida o anterior.`,
    tags,
    security: "session",
    request: { params: memberParamsSchema },
    responses: {
      202: { description: "Convite reenviado.", schema: dataEnvelope(acceptedSchema) },
      ...authenticatedErrors,
      ...errors.notFound,
      ...errors.businessRule,
      ...errors.rateLimited,
    },
  },
];
