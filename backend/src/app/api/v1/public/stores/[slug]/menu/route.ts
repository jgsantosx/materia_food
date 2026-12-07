import { getPublicMenu } from "@/modules/catalog/public-menu.service";
import { publicStoreParamsSchema } from "@/modules/stores/stores.schemas";
import { apiHandler } from "@/shared/http/api-handler";
import { ok } from "@/shared/http/api-response";
import { parseParams } from "@/shared/http/request";

type Params = { slug: string };

/**
 * GET /api/v1/public/stores/{slug}/menu — cardápio público (sem autenticação).
 * ETag + Cache-Control: no-cache: o navegador sempre revalida (disponibilidade
 * muda durante o expediente), mas recebe 304 sem corpo quando nada mudou.
 */
export const GET = apiHandler<Params>(async (request, { params }) => {
  const { slug } = parseParams(params, publicStoreParamsSchema);
  const { menu, etag } = await getPublicMenu(slug);
  const headers = { ETag: etag, "Cache-Control": "no-cache" };
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag)) {
    return new Response(null, { status: 304, headers });
  }
  return ok(menu, { headers });
});
