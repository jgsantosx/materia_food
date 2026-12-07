import { forgotPasswordBodySchema } from "@/modules/auth/auth.schemas";
import { requestPasswordReset } from "@/modules/auth/auth.service";
import { apiHandler } from "@/shared/http/api-handler";
import { accepted } from "@/shared/http/api-response";
import { parseJsonBody } from "@/shared/http/request";
import { getClientInfo } from "@/shared/security/client-info";

/** POST /api/v1/auth/password/forgot — envia o link de redefinição (resposta igual exista ou não a conta). */
export const POST = apiHandler(async (request) => {
  const input = await parseJsonBody(request, forgotPasswordBodySchema);
  await requestPasswordReset(input, getClientInfo(request));
  return accepted("Se houver uma conta com este e-mail, enviaremos um link para redefinir a senha.");
});
