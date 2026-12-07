import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { authenticatedErrors, errors } from "@/shared/http/openapi-responses";
import { z } from "@/shared/validators/zod";

import {
  acceptedSchema,
  authResultSchema,
  changePasswordBodySchema,
  forgotPasswordBodySchema,
  inspectTokenBodySchema,
  loginBodySchema,
  revokedSessionsSchema,
  sessionParamsSchema,
  sessionSchema,
  setPasswordBodySchema,
  signupBodySchema,
  tokenInfoSchema,
} from "./auth.schemas";

const tags = ["Autenticação"];
const setCookie = "Define o cookie de sessão (HttpOnly, SameSite=Lax).";

export const authRoutes: RouteDoc[] = [
  {
    method: "post",
    path: "/api/v1/auth/signup",
    operationId: "signup",
    summary: "Iniciar cadastro",
    description:
      "Cria a conta sem senha e envia um link ao e-mail; a senha é definida em `POST /auth/password/set`. A resposta é sempre 202, exista ou não uma conta com o e-mail (contra enumeração).",
    tags,
    request: { body: signupBodySchema },
    responses: { 202: { description: "Solicitação aceita.", schema: dataEnvelope(acceptedSchema) }, ...errors.validation, ...errors.rateLimited },
  },
  {
    method: "post",
    path: "/api/v1/auth/login",
    operationId: "login",
    summary: "Entrar",
    description: `${setCookie} Falhas devolvem sempre INVALID_CREDENTIALS. Limite por IP e por conta.`,
    tags,
    request: { body: loginBodySchema },
    responses: {
      200: { description: "Autenticado.", schema: dataEnvelope(authResultSchema) },
      ...errors.validation,
      401: { description: "E-mail ou senha incorretos (INVALID_CREDENTIALS)." },
      ...errors.rateLimited,
    },
  },
  {
    method: "post",
    path: "/api/v1/auth/logout",
    operationId: "logout",
    summary: "Sair",
    description: "Revoga a sessão atual e apaga o cookie. Idempotente.",
    tags,
    responses: { 204: { description: "Sessão encerrada." } },
  },
  {
    method: "post",
    path: "/api/v1/auth/password/forgot",
    operationId: "forgotPassword",
    summary: "Esqueci minha senha",
    description: "Envia o link de redefinição (válido por 1 hora). Sempre 202.",
    tags,
    request: { body: forgotPasswordBodySchema },
    responses: { 202: { description: "Solicitação aceita.", schema: dataEnvelope(acceptedSchema) }, ...errors.validation, ...errors.rateLimited },
  },
  {
    method: "post",
    path: "/api/v1/auth/tokens/inspect",
    operationId: "inspectEmailToken",
    summary: "Consultar link de e-mail",
    description: "Informa o propósito (SIGNUP, INVITATION, PASSWORD_RESET) e o e-mail de um link válido, sem consumi-lo.",
    tags,
    request: { body: inspectTokenBodySchema },
    responses: {
      200: { description: "Link válido.", schema: dataEnvelope(tokenInfoSchema) },
      400: { description: "Link inválido, usado ou expirado (TOKEN_INVALID)." },
      ...errors.rateLimited,
    },
  },
  {
    method: "post",
    path: "/api/v1/auth/password/set",
    operationId: "setPassword",
    summary: "Definir senha pelo link do e-mail",
    description: `Conclui cadastro, aceita convite ou redefine a senha. Confirma o e-mail, invalida os demais links, encerra as sessões anteriores, ativa convites pendentes e já autentica. ${setCookie}`,
    tags,
    request: { body: setPasswordBodySchema },
    responses: {
      200: {
        description: "Senha definida e sessão criada.",
        schema: dataEnvelope(authResultSchema.extend({ purpose: tokenInfoSchema.shape.purpose })),
      },
      400: { description: "Senha fora da política ou link inválido (TOKEN_INVALID)." },
      ...errors.rateLimited,
    },
  },
  {
    method: "post",
    path: "/api/v1/auth/password/change",
    operationId: "changePassword",
    summary: "Alterar senha",
    description: "Exige a senha atual. Encerra todas as outras sessões; a atual continua ativa.",
    tags,
    security: "session",
    request: { body: changePasswordBodySchema },
    responses: {
      200: { description: "Senha alterada.", schema: dataEnvelope(revokedSessionsSchema) },
      ...errors.validation,
      ...authenticatedErrors,
      422: { description: "Senha atual incorreta (INVALID_CURRENT_PASSWORD)." },
      ...errors.rateLimited,
    },
  },
  {
    method: "get",
    path: "/api/v1/auth/sessions",
    operationId: "listSessions",
    summary: "Minhas sessões ativas",
    tags,
    security: "session",
    responses: { 200: { description: "Sessões.", schema: dataEnvelope(z.array(sessionSchema)) }, ...errors.unauthenticated },
  },
  {
    method: "delete",
    path: "/api/v1/auth/sessions",
    operationId: "revokeOtherSessions",
    summary: "Encerrar as outras sessões",
    tags,
    security: "session",
    responses: { 200: { description: "Sessões encerradas.", schema: dataEnvelope(revokedSessionsSchema) }, ...errors.unauthenticated },
  },
  {
    method: "delete",
    path: "/api/v1/auth/sessions/{sessionId}",
    operationId: "revokeSession",
    summary: "Encerrar uma sessão",
    description: "Só encerra sessões do próprio usuário. Encerrar a atual também apaga o cookie.",
    tags,
    security: "session",
    request: { params: sessionParamsSchema },
    responses: { 204: { description: "Sessão encerrada." }, ...errors.unauthenticated, ...errors.notFound },
  },
];

