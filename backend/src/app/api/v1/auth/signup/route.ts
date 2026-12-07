import { signupBodySchema } from "@/modules/auth/auth.schemas";
import { signup } from "@/modules/auth/auth.service";
import { apiHandler } from "@/shared/http/api-handler";
import { accepted } from "@/shared/http/api-response";
import { parseJsonBody } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** POST /api/v1/auth/signup — inicia o cadastro; a senha é criada pelo link enviado ao e-mail. */
export const POST = apiHandler(async (request) => {
  const input = await parseJsonBody(request, signupBodySchema);
  await signup(input, getClientInfo(request));
  return accepted("Se o e-mail puder ser usado, enviaremos um link para você confirmar e criar sua senha.");
});
