import { logout } from "@/modules/auth/auth.service";
import { optionalSession } from "@/modules/auth/request-auth";
import { buildClearedSessionCookie } from "@/modules/auth/session-cookie";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent } from "@/shared/http/api-response";
import { getClientInfo } from "@/shared/security/client-info";

/** POST /api/v1/auth/logout — revoga a sessão atual (idempotente) e apaga o cookie. */
export const POST = apiHandler(async (request) => {
  await logout(await optionalSession(request), getClientInfo(request));
  return noContent({ "Set-Cookie": buildClearedSessionCookie() });
});
