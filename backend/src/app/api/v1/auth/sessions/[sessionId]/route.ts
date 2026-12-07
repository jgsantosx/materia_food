import { sessionParamsSchema } from "@/modules/auth/auth.schemas";
import { revokeOwnSession } from "@/modules/auth/auth.service";
import { requireSession } from "@/modules/auth/request-auth";
import { buildClearedSessionCookie } from "@/modules/auth/session-cookie";
import { apiHandler } from "@/shared/http/api-handler";
import { noContent } from "@/shared/http/api-response";
import { parseParams } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** DELETE /api/v1/auth/sessions/{sessionId} — encerra uma sessão do próprio usuário. */
export const DELETE = apiHandler<{ sessionId: string }>(async (request, { params }) => {
  const auth = await requireSession(request);
  const { sessionId } = parseParams(params, sessionParamsSchema);
  const { current } = await revokeOwnSession(auth, sessionId, getClientInfo(request));
  return noContent(current ? { "Set-Cookie": buildClearedSessionCookie() } : undefined);
});
