import { NextRequest } from "next/server";

import type { Mailer, MailMessage } from "@/lib/mailer";

/**
 * Chama Route Handlers reais (wrapper + auth + service + Prisma) sem subir o
 * servidor HTTP. O IP do cliente vai em X-Forwarded-For (TRUSTED_PROXY_HOPS=1).
 */

type RouteHandler = (request: NextRequest, context: { params: Promise<never> }) => Promise<Response>;

export interface CallOptions {
  body?: unknown;
  /** Corpo multipart/form-data (uploads); o boundary é definido pelo próprio Request. */
  form?: FormData;
  cookie?: string | null;
  params?: Record<string, string>;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  ip?: string;
}

export interface CallResult {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- corpo JSON livre, verificado pelos expect()
  body: any;
  headers: Headers;
  /** "fc_session=<token>" se a resposta definiu o cookie de sessão. */
  sessionCookie: string | null;
  /** A resposta mandou apagar o cookie de sessão. */
  clearedCookie: boolean;
  /** "fc_guest=<token>" se a resposta definiu o cookie de visitante. */
  guestCookie: string | null;
  /** Corpo bruto (respostas binárias, ex.: imagens). */
  bytes: Buffer;
}

export const TEST_IP = "203.0.113.10";

export async function call(handler: unknown, method: string, path: string, options: CallOptions = {}): Promise<CallResult> {
  const url = new URL(path, "http://localhost:4000");
  for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value);

  const headers = new Headers(options.headers);
  headers.set("x-forwarded-for", options.ip ?? TEST_IP);
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.body !== undefined) headers.set("content-type", "application/json");

  const request = new NextRequest(url, {
    method,
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    ...(options.form !== undefined ? { body: options.form } : {}),
  });
  const response = await (handler as RouteHandler)(request, {
    params: Promise.resolve(options.params ?? {}) as Promise<never>,
  });

  const bytes = Buffer.from(await response.arrayBuffer());
  const isJson = (response.headers.get("content-type") ?? "").includes("json");
  const text = isJson ? bytes.toString("utf8") : "";
  const setCookie = response.headers.get("set-cookie") ?? "";
  const match = /(?:^|,\s*)(fc_session=([^;]*))/.exec(setCookie);
  const guest = /(?:^|,\s*)(fc_guest=([^;]+))/.exec(setCookie);
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    headers: response.headers,
    sessionCookie: match && match[2] ? match[1] ?? null : null,
    clearedCookie: Boolean(match && match[2] === "" && /Max-Age=0/.test(setCookie)),
    guestCookie: guest?.[1] ?? null,
    bytes,
  };
}

/** Mailer de teste: guarda as mensagens em memória. */
export class TestMailbox implements Mailer {
  readonly enabled = true;
  messages: Array<MailMessage> = [];

  send(message: MailMessage): Promise<void> {
    this.messages.push(message);
    return Promise.resolve();
  }

  clear(): void {
    this.messages = [];
  }

  to(email: string): MailMessage[] {
    return this.messages.filter((message) => message.to === email);
  }

  last(email: string): MailMessage {
    const message = this.to(email).at(-1);
    if (!message) throw new Error(`Nenhum e-mail para ${email}`);
    return message;
  }

  /** Extrai o token do link (#token=...) do último e-mail enviado ao endereço. */
  tokenFor(email: string): string {
    const match = /#token=([A-Za-z0-9_-]{43})/.exec(this.last(email).text);
    if (!match?.[1]) throw new Error(`O último e-mail para ${email} não tem link com token`);
    return match[1];
  }
}
