import { listSessions, revokeOtherSessions } from "@/modules/auth/auth.service";
import { requireSession } from "@/modules/auth/request-auth";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { getClientInfo } from "@/shared/security/client-info";

/** GET /api/v1/auth/sessions — sessões ativas do usuário. */
export const GET = apiHandler(async (request) => {
  const auth = await requireSession(request);
  return ok(await listSessions(auth));
});

/** DELETE /api/v1/auth/sessions — encerra todas as sessões, exceto a atual. */
export const DELETE = apiHandler(async (request) => {
  const auth = await requireSession(request);
  return ok(await revokeOtherSessions(auth, getClientInfo(request)));
});
