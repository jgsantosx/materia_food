import { EnvValidationError, getEnv } from "@/config/env";
import { logger } from "@/lib/logger";
import { scheduleAuthMaintenance } from "@/modules/auth/auth.maintenance";

/**
 * Boot do servidor (runtime Node.js).
 *  • Valida as variáveis de ambiente: com configuração inválida o processo
 *    encerra imediatamente (fail fast), em vez de falhar na primeira requisição.
 *  • Agenda a limpeza periódica de sessões e links expirados.
 */
try {
  const env = getEnv();
  logger.info("server.starting", {
    nodeEnv: env.NODE_ENV,
    version: process.env.APP_VERSION ?? "dev",
    redisConfigured: Boolean(env.REDIS_URL),
    mailConfigured: Boolean(env.SMTP_URL),
    trustedProxyHops: env.TRUSTED_PROXY_HOPS,
    apiDocsEnabled: env.API_DOCS_ENABLED,
  });
  if (!env.SMTP_URL) {
    logger.warn("mail.disabled", {
      message: "SMTP_URL não configurado: cadastro, convites e recuperação de senha não enviarão e-mails.",
    });
  }
  scheduleAuthMaintenance();
} catch (error) {
  if (error instanceof EnvValidationError) {
    logger.error("server.invalid_environment", { issues: error.issues });
    process.exit(1);
  }
  throw error;
}
