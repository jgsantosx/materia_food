import { loginBodySchema } from "@/modules/auth/auth.schemas";
import { login } from "@/modules/auth/auth.service";
import { buildSessionCookie } from "@/modules/auth/session-cookie";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** POST /api/v1/auth/login — cria a sessão e devolve o cookie HttpOnly. */
export const POST = apiHandler(async (request) => {
  const input = await parseJsonBody(request, loginBodySchema);
  const { session, user } = await login(input, getClientInfo(request));
  return ok({ user }, { headers: { "Set-Cookie": buildSessionCookie(session.token) } });
});
