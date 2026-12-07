import { EnvValidationError, getEnv } from "@/config/env";
import { logger } from "@/lib/logger";

/**
 * Validação das variáveis de ambiente no boot (runtime Node.js).
 * Com configuração inválida o processo encerra imediatamente (fail fast),
 * em vez de falhar na primeira requisição.
 */
try {
  const env = getEnv();
  logger.info("server.starting", {
    nodeEnv: env.NODE_ENV,
    version: process.env.APP_VERSION ?? "dev",
    redisConfigured: Boolean(env.REDIS_URL),
    apiDocsEnabled: env.API_DOCS_ENABLED,
  });
} catch (error) {
  if (error instanceof EnvValidationError) {
    logger.error("server.invalid_environment", { issues: error.issues });
    process.exit(1);
  }
  throw error;
}
