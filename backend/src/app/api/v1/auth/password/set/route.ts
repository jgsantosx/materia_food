import { setPasswordBodySchema } from "@/modules/auth/auth.schemas";
import { setPasswordWithToken } from "@/modules/auth/auth.service";
import { buildSessionCookie } from "@/modules/auth/session-cookie";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** POST /api/v1/auth/password/set — consome o link do e-mail (cadastro, convite ou recuperação) e define a senha. */
export const POST = apiHandler(async (request) => {
  const input = await parseJsonBody(request, setPasswordBodySchema);
  const { session, user, purpose } = await setPasswordWithToken(input, getClientInfo(request));
  return ok({ user, purpose }, { headers: { "Set-Cookie": buildSessionCookie(session.token) } });
});
