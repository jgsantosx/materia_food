import { NextResponse, type NextRequest } from "next/server";

import { getEnv } from "@/config/env";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/shared/http/request-id";
import {
  corsPreflightHeaders,
  corsResponseHeaders,
  createCorsPolicy,
  isOriginAllowed,
  type CorsPolicy,
} from "@/shared/security/cors";

/**
 * Borda da API (Next.js 16 `proxy`, runtime Node.js). Roda antes de toda rota /api.
 *  • gera/propaga o x-request-id para o handler e para a resposta;
 *  • responde preflights CORS e anexa cabeçalhos CORS para origens autorizadas;
 *  • aplica CSP restritiva às respostas JSON (a página /docs define a sua).
 *
 * Autenticação e tenant NÃO são resolvidos aqui: isso acontece no handler, com
 * acesso ao banco e erros padronizados (Fase 2).
 */

const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const DOCS_PATH = "/api/v1/docs";

let corsPolicy: CorsPolicy | undefined;
function getCorsPolicy(): CorsPolicy {
  if (!corsPolicy) {
    const env = getEnv();
    corsPolicy = createCorsPolicy(env.FRONTEND_URL, env.CORS_ORIGINS);
  }
  return corsPolicy;
}

export function proxy(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  const origin = request.headers.get("origin");
  const allowed = isOriginAllowed(origin, getCorsPolicy());

  if (request.method === "OPTIONS") {
    const headers = new Headers({ [REQUEST_ID_HEADER]: requestId, Vary: "Origin" });
    if (!allowed) return new NextResponse(null, { status: 403, headers });
    for (const [key, value] of Object.entries(corsPreflightHeaders(origin))) headers.set(key, value);
    return new NextResponse(null, { status: 204, headers });
  }

  const forwardedHeaders = new Headers(request.headers);
  forwardedHeaders.set(REQUEST_ID_HEADER, requestId);
  const response = NextResponse.next({ request: { headers: forwardedHeaders } });

  response.headers.set(REQUEST_ID_HEADER, requestId);
  response.headers.append("Vary", "Origin");
  if (allowed) {
    for (const [key, value] of Object.entries(corsResponseHeaders(origin))) response.headers.set(key, value);
  }
  if (request.nextUrl.pathname !== DOCS_PATH) {
    response.headers.set("Content-Security-Policy", API_CSP);
  }
  return response;
}

export const config = {
  matcher: ["/api/:path*"],
};
