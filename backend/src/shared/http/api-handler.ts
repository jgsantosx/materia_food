import type { NextRequest } from "next/server";

import { logger as rootLogger, type Logger } from "@/lib/logger";
import { toAppError } from "@/shared/errors";

import { errorResponse } from "./api-response";
import { REQUEST_ID_HEADER, resolveRequestId } from "./request-id";

/**
 * Wrapper de todos os Route Handlers da API.
 *
 * Responsabilidades (e somente estas):
 *  • request-id em toda resposta e em todo log da requisição;
 *  • captura de qualquer erro → envelope de erro padronizado (sem vazar detalhes);
 *  • log de acesso (método, rota, status, duração) — nunca o corpo;
 *  • Cache-Control: no-store por padrão (respostas da API podem conter dados privados).
 *
 * Regras de negócio ficam nos services; o handler apenas valida entrada,
 * monta o contexto e chama o service.
 */

export type RouteParams = Record<string, string | string[] | undefined>;

export interface HandlerContext<P extends RouteParams> {
  params: P;
  requestId: string;
  logger: Logger;
}

export type ApiRouteHandler<P extends RouteParams> = (
  request: NextRequest,
  context: HandlerContext<P>,
) => Response | Promise<Response>;

/** Assinatura exigida pelo Next.js para Route Handlers. */
export type NextRouteHandler<P extends RouteParams> = (
  request: NextRequest,
  context: { params: Promise<P> },
) => Promise<Response>;

export function apiHandler<P extends RouteParams = RouteParams>(handler: ApiRouteHandler<P>): NextRouteHandler<P> {
  return async (request, routeContext) => {
    const startedAt = performance.now();
    const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
    const log = rootLogger.child({ requestId });
    const method = request.method;
    const path = request.nextUrl.pathname;

    let response: Response;
    try {
      // Rotas sem segmentos dinâmicos podem receber params indefinido.
      const params: P = (await routeContext?.params) ?? ({} as P);
      response = await handler(request, { params, requestId, logger: log });
    } catch (error) {
      const appError = toAppError(error);
      if (appError.status >= 500) {
        log.error("request.failed", { method, path, status: appError.status, error });
      } else if (appError.cause !== undefined) {
        // 4xx originado de erro de infraestrutura (ex.: CHECK do banco): merece atenção.
        log.warn("request.rejected", { method, path, status: appError.status, code: appError.code, error: appError.cause });
      } else {
        log.info("request.rejected", { method, path, status: appError.status, code: appError.code });
      }
      response = errorResponse(appError, requestId);
    }

    response = withDefaultHeaders(response, requestId);
    log.info("request.completed", {
      method,
      path,
      status: response.status,
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
    });
    return response;
  };
}

function withDefaultHeaders(response: Response, requestId: string): Response {
  try {
    response.headers.set(REQUEST_ID_HEADER, requestId);
    if (!response.headers.has("cache-control")) response.headers.set("cache-control", "no-store");
    return response;
  } catch {
    // Cabeçalhos imutáveis (ex.: Response.redirect): recria a resposta.
    const headers = new Headers(response.headers);
    headers.set(REQUEST_ID_HEADER, requestId);
    if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
}
