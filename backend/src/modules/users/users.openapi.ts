import { userSchema } from "@/modules/auth/auth.schemas";
import { dataEnvelope, type RouteDoc } from "@/shared/http/openapi";
import { errors } from "@/shared/http/openapi-responses";

import { meSchema, updateMeBodySchema } from "./users.schemas";

const tags = ["Conta"];

export const userRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api/v1/me",
    operationId: "getMe",
    summary: "Usuário logado e seus vínculos",
    description: "Empresas, lojas acessíveis e permissões de cada vínculo ativo. A autorização é refeita no servidor a cada requisição.",
    tags,
    security: "session",
    responses: { 200: { description: "Dados do usuário.", schema: dataEnvelope(meSchema) }, ...errors.unauthenticated },
  },
  {
    method: "patch",
    path: "/api/v1/me",
    operationId: "updateMe",
    summary: "Atualizar perfil",
    tags,
    security: "session",
    request: { body: updateMeBodySchema },
    responses: { 200: { description: "Perfil atualizado.", schema: dataEnvelope(userSchema) }, ...errors.validation, ...errors.unauthenticated },
  },
];
