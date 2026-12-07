import { changePasswordBodySchema } from "@/modules/auth/auth.schemas";
import { changePassword } from "@/modules/auth/auth.service";
import { requireSession } from "@/modules/auth/request-auth";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** POST /api/v1/auth/password/change — troca a senha e encerra as demais sessões. */
export const POST = apiHandler(async (request) => {
  const auth = await requireSession(request);
  const input = await parseJsonBody(request, changePasswordBodySchema);
  return ok(await changePassword(auth, input, getClientInfo(request)));
});
