import { requireSession } from "@/modules/auth/request-auth";
import { updateMeBodySchema } from "@/modules/users/users.schemas";
import { getMe, updateMe } from "@/modules/users/users.service";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseJsonBody } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** GET /api/v1/me — usuário logado, vínculos, lojas acessíveis e permissões. */
export const GET = apiHandler(async (request) => {
  const auth = await requireSession(request);
  return ok(await getMe(auth));
});

/** PATCH /api/v1/me — atualiza nome e telefone. */
export const PATCH = apiHandler(async (request) => {
  const auth = await requireSession(request);
  const input = await parseJsonBody(request, updateMeBodySchema);
  return ok(await updateMe(auth, input, getClientInfo(request)));
});
