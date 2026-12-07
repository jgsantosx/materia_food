import { inspectTokenBodySchema } from "@/modules/auth/auth.schemas";
import { inspectUserToken } from "@/modules/auth/auth.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** POST /api/v1/auth/tokens/inspect — informa o propósito de um link de e-mail (sem consumi-lo). */
export const POST = apiHandler(async (request) => {
  const { token } = await parseJsonBody(request, inspectTokenBodySchema);
  return ok(await inspectUserToken(token, getClientInfo(request)));
});
