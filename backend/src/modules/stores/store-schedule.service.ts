import type { StoreAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { BusinessRuleError, NotFoundError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";

import { minutesToTime, openingHoursIssues, storeScheduleNow, type OpeningInterval, type StoreSchedule } from "./opening-hours";
import type { ReplaceOpeningHoursInput } from "./stores.schemas";

/**
 * Horários de funcionamento (Fase 5). A grade é salva inteira (PUT): a tela
 * edita a semana toda e o servidor valida sobreposições antes de gravar.
 * As regras de "aberta agora" ficam em opening-hours.ts (funções puras).
 */

export const OPENING_HOURS_INVALID = "OPENING_HOURS_INVALID";

export async function loadOpeningIntervals(db: TenantDb, storeId: string): Promise<OpeningInterval[]> {
  return db.storeOpeningHour.findMany({
    where: { storeId },
    select: { dayOfWeek: true, opensAt: true, closesAt: true },
    orderBy: [{ dayOfWeek: "asc" }, { opensAt: "asc" }],
  });
}

/** Situação de horário da loja agora, no fuso dela. */
export async function loadStoreSchedule(db: TenantDb, storeId: string, timezone: string, now: Date = new Date()): Promise<StoreSchedule> {
  return storeScheduleNow(await loadOpeningIntervals(db, storeId), timezone, now);
}

async function view(db: TenantDb, storeId: string) {
  const store = await db.store.findFirst({ where: { id: storeId }, select: { timezone: true } });
  if (!store) throw new NotFoundError("Loja não encontrada.");
  const intervals = await loadOpeningIntervals(db, storeId);
  return {
    timezone: store.timezone,
    intervals: intervals.map((interval) => ({
      dayOfWeek: interval.dayOfWeek,
      opensAt: minutesToTime(interval.opensAt),
      closesAt: minutesToTime(interval.closesAt),
    })),
    schedule: storeScheduleNow(intervals, store.timezone),
  };
}
export type OpeningHoursDto = Awaited<ReturnType<typeof view>>;

export async function getOpeningHours(access: StoreAccess): Promise<OpeningHoursDto> {
  return withTenant(access.tenantId, (db) => view(db, access.storeId));
}

export async function replaceOpeningHours(access: StoreAccess, input: ReplaceOpeningHoursInput, client: ClientInfo): Promise<OpeningHoursDto> {
  const issues = openingHoursIssues(input.intervals);
  if (issues.length > 0) throw new BusinessRuleError(OPENING_HOURS_INVALID, issues[0] ?? "Horários inválidos.", { issues });
  return withTenant(access.tenantId, async (db) => {
    await db.storeOpeningHour.deleteMany({ where: { storeId: access.storeId } });
    if (input.intervals.length > 0) {
      await db.storeOpeningHour.createMany({
        data: input.intervals.map((interval) => ({ tenantId: access.tenantId, storeId: access.storeId, ...interval })),
      });
    }
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.STORE_UPDATED,
      entityType: "store",
      entityId: access.storeId,
      metadata: { openingHours: input.intervals.length },
      ipAddress: client.ipAddress,
    });
    return view(db, access.storeId);
  });
}
