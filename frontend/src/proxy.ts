import { NextResponse, type NextRequest } from "next/server";

/**
 * Encaminha /api/* para o backend, mantendo a MESMA ORIGEM para o navegador
 * (cookies de sessão first-party, inclusive em domínios personalizados).
 *
 * Em produção o reverse proxy (Caddy, Fase 7) roteia /api/* direto ao backend e
 * este rewrite deixa de ser usado; os caminhos são idênticos nos dois cenários.
 * BACKEND_INTERNAL_URL é lida em runtime: a mesma imagem serve qualquer ambiente.
 */
export function proxy(request: NextRequest) {
  const backendUrl = process.env.BACKEND_INTERNAL_URL;
  if (!backendUrl) {
    return NextResponse.json(
      { error: { code: "SERVICE_UNAVAILABLE", message: "API não configurada.", requestId: "" } },
      { status: 503 },
    );
  }
  const target = new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, backendUrl);
  return NextResponse.rewrite(target);
}

export const config = {
  matcher: ["/api/:path*"],
};
