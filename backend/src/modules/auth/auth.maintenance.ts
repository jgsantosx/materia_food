import { logger } from "@/lib/logger";
import { purgeExpiredGuestSessions } from "@/modules/guest/guest-session";
import { getPrisma } from "@/shared/database/prisma";

/**
 * Retenção (LGPD: minimização): sessões encerradas/expiradas e links de e-mail
 * usados/expirados são apagados após 30 dias. A auditoria guarda o histórico
 * relevante (logins, trocas de senha) sem o material sensível.
 */

const RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;

export async function purgeExpiredAuthRecords(now = new Date()): Promise<{ sessions: number; tokens: number }> {
  const cutoff = new Date(now.getTime() - RETENTION_MS);
  const prisma = getPrisma();
  const [sessions, tokens] = await Promise.all([
    prisma.session.deleteMany({ where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] } }),
    prisma.userToken.deleteMany({ where: { OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }] } }),
  ]);
  return { sessions: sessions.count, tokens: tokens.count };
}

const INTERVAL_MS = 6 * 60 * 60 * 1_000;
const FIRST_RUN_DELAY_MS = 60_000;

/** Agenda a limpeza no processo do servidor (idempotente: várias instâncias não conflitam). */
export function scheduleAuthMaintenance(): void {
  const run = () => {
    Promise.all([purgeExpiredAuthRecords(), purgeExpiredGuestSessions()])
      .then(([removed, guestSessions]) => logger.info("auth.maintenance.purged", { ...removed, guestSessions }))
      .catch((error: unknown) => logger.warn("auth.maintenance.failed", { error }));
  };
  setTimeout(run, FIRST_RUN_DELAY_MS).unref();
  setInterval(run, INTERVAL_MS).unref();
}
