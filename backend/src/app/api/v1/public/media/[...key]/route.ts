import { readMedia } from "@/modules/media/media.service";
import { NotFoundError } from "@/shared/errors";
import { apiHandler } from "@/shared/http/api-handler";

type Params = { key: string[] };

/**
 * GET /api/v1/public/media/{chave} — imagens do catálogo (WebP regravado pelo servidor).
 * A chave é validada por expressão estrita (sem "..", sem caminhos arbitrários).
 * Imutável: uma imagem nova sempre recebe uma chave nova.
 */
export const GET = apiHandler<Params>(async (_request, { params }) => {
  const key = Array.isArray(params.key) ? params.key.join("/") : "";
  const data = await readMedia(key);
  if (!data) throw new NotFoundError("Imagem não encontrada.");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(data.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  });
});
