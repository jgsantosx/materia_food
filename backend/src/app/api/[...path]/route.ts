import { NotFoundError } from "@/shared/errors";
import { apiHandler } from "@/shared/http/api-handler";

/**
 * Qualquer rota /api/* inexistente responde 404 no envelope padrão da API
 * (em vez da página HTML de 404 do Next.js). Rotas específicas têm precedência.
 */
const notFound = apiHandler(() => {
  throw new NotFoundError("Rota não encontrada.");
});

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
