import { z } from "@/shared/validators/zod";

/**
 * Variáveis de ambiente do backend, validadas na inicialização
 * (src/instrumentation.ts). O processo não sobe com configuração inválida.
 *
 * Leitura preguiçosa (`getEnv`): nada é validado durante o `next build`,
 * que importa os módulos sem as variáveis de runtime.
 */

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const postgresUrl = z.url({
  protocol: /^postgres(ql)?$/,
  error: "deve ser uma URL postgresql://usuario:senha@host:porta/banco",
});

const httpUrl = z.url({ protocol: /^https?$/, error: "deve ser uma URL http(s) válida" });

const originList = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (!value) return [] as string[];
      const origins: string[] = [];
      for (const raw of value.split(",")) {
        const candidate = raw.trim();
        if (!candidate) continue;
        try {
          const url = new URL(candidate);
          if (!/^https?:$/.test(url.protocol) || url.pathname !== "/" || url.search || url.hash) {
            throw new Error("not an origin");
          }
          origins.push(url.origin);
        } catch {
          ctx.addIssue({ code: "custom", message: `origem inválida: "${candidate}" (use esquema://host[:porta])` });
        }
      }
      return origins;
    }),
);

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  DATABASE_URL: postgresUrl,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

  REDIS_URL: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^rediss?$/, error: "deve ser uma URL redis:// ou rediss://" }).optional(),
  ),

  FRONTEND_URL: httpUrl,
  BACKEND_URL: httpUrl,
  CORS_ORIGINS: originList,

  AUTH_SECRET: z.string().min(32, "deve ter pelo menos 32 caracteres (gere com: openssl rand -hex 32)"),

  /**
   * Quantos proxies reversos confiáveis ficam na frente do backend (Caddy = 1).
   * O IP do cliente (rate limit, sessões, auditoria) é lido de X-Forwarded-For
   * contando esse número de saltos a partir da direita. 0 = ignorar o cabeçalho.
   */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),

  /**
   * Diretório das imagens enviadas (produtos, categorias). No Docker é um volume
   * (`media_data`). Relativo ao diretório de trabalho do processo.
   */
  STORAGE_DIR: z.string().trim().min(1).default("./storage"),

  // E-mail transacional (cadastro, convites, recuperação de senha). Sem SMTP_URL,
  // nenhum e-mail é enviado e o boot registra o aviso `mail.disabled`.
  SMTP_URL: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^smtps?$/, error: "deve ser uma URL smtp://usuario:senha@host:porta ou smtps://" }).optional(),
  ),
  MAIL_FROM: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .regex(/^(?:[^<>@]+<[^<>\s@]+@[^<>\s@]+>|[^<>\s@]+@[^<>\s@]+)$/, 'use "Nome <email@dominio>" ou email@dominio')
      .optional(),
  ),

  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
  API_DOCS_ENABLED: z.preprocess(emptyToUndefined, z.stringbool().default(false)),

  // Fase 6 — integração Mercado Pago (opcionais até lá).
  MERCADO_PAGO_ACCESS_TOKEN: z.preprocess(emptyToUndefined, z.string().optional()),
  MERCADO_PAGO_WEBHOOK_SECRET: z.preprocess(emptyToUndefined, z.string().optional()),
}).superRefine((env, ctx) => {
  if (env.SMTP_URL && !env.MAIL_FROM) {
    ctx.addIssue({ code: "custom", path: ["MAIL_FROM"], message: "obrigatório quando SMTP_URL está definido" });
  }
});

export type Env = z.output<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Variáveis de ambiente inválidas:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
    this.name = "EnvValidationError";
  }
}

/** Valida um conjunto de variáveis. As mensagens nunca incluem os valores (podem ser segredos). */
export function parseEnv(source: Record<string, string | undefined>): Readonly<Env> {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(raiz)"}: ${issue.message}`),
    );
  }
  return Object.freeze(result.data);
}

let cached: Readonly<Env> | undefined;

export function getEnv(): Readonly<Env> {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Somente para testes. */
export function resetEnvCache(): void {
  cached = undefined;
}
