import type { Prisma } from "@/generated/prisma/client";
import type { MembershipStatus } from "@/generated/prisma/enums";
import type { TenantAccess } from "@/modules/access/access.service";
import { roleDefinition, type TeamRoleKey } from "@/modules/access/permissions";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { addedToTeamEmail, invitationEmail } from "@/modules/auth/auth.emails";
import { deliverMail } from "@/modules/auth/mail-delivery";
import { hasUsablePassword, UNUSABLE_PASSWORD_HASH } from "@/modules/auth/password";
import { issueUserToken } from "@/modules/auth/user-tokens";
import { storeSummaryDto, storeSummarySelect } from "@/modules/stores/stores.dto";
import { getPrisma } from "@/shared/database/prisma";
import { lockTenant, withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, BusinessRuleError, getUniqueViolation, NotFoundError } from "@/shared/errors";
import { buildPageMeta, toSkipTake } from "@/shared/http/pagination";
import type { ClientInfo } from "@/shared/security/client-info";
import { enforceRateLimit } from "@/shared/security/rate-limit";

import type { InviteMemberInput, ListMembersQuery, UpdateMemberInput } from "./members.schemas";

/**
 * Equipe da empresa (memberships).
 *
 * Convite: se a pessoa já tem conta com senha, o vínculo nasce ACTIVE e ela é
 * avisada por e-mail; senão, a conta é criada sem senha, o vínculo nasce
 * INVITED e o e-mail leva o link para definir a senha (que ativa o vínculo).
 *
 * Invariante: a empresa sempre tem ao menos um OWNER ativo. Alterações de papel
 * e remoções travam a linha do tenant (lockTenant) para que duas alterações
 * simultâneas não removam os dois últimos proprietários.
 */

export const MEMBER_ALREADY_EXISTS = "MEMBER_ALREADY_EXISTS";
export const MEMBERSHIP_REVOKED = "MEMBERSHIP_REVOKED";
export const MEMBERSHIP_NOT_PENDING = "MEMBERSHIP_NOT_PENDING";
export const LAST_OWNER = "LAST_OWNER";
export const STORE_NOT_IN_TENANT = "STORE_NOT_IN_TENANT";
export const USER_UNAVAILABLE = "USER_UNAVAILABLE";

/** Convites por empresa por hora (anti-spam). */
const INVITES_PER_TENANT = { name: "invite:tenant", limit: 50, windowSeconds: 60 * 60 } as const;

const memberSelect = {
  id: true,
  status: true,
  roleKey: true,
  storeId: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { name: true } },
  store: { select: storeSummarySelect },
  user: { select: { id: true, name: true, email: true } },
} as const satisfies Prisma.MembershipSelect;

type MemberRow = Prisma.MembershipGetPayload<{ select: typeof memberSelect }>;

export function memberDto(row: MemberRow) {
  return {
    id: row.id,
    status: row.status,
    role: { key: row.roleKey, name: row.role.name },
    store: row.store ? storeSummaryDto(row.store) : null,
    user: { id: row.user.id, name: row.user.name, email: row.user.email },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type MemberDto = ReturnType<typeof memberDto>;

export interface Actor {
  userId: string;
  name: string;
}

async function assertStoreInTenant(db: TenantDb, tenantId: string, storeId: string): Promise<void> {
  const store = await db.store.findFirst({ where: { id: storeId, tenantId, deletedAt: null }, select: { id: true } });
  if (!store) {
    throw new BusinessRuleError(STORE_NOT_IN_TENANT, "A loja informada não pertence a esta empresa.", {
      details: [{ location: "body", path: "storeId", message: "loja não encontrada nesta empresa" }],
    });
  }
}

async function assertNotLastOwner(db: TenantDb, tenantId: string, membershipId: string): Promise<void> {
  const otherOwners = await db.membership.count({
    where: { tenantId, roleKey: "OWNER", status: "ACTIVE", storeId: null, id: { not: membershipId } },
  });
  if (otherOwners === 0) {
    throw new BusinessRuleError(LAST_OWNER, "A empresa precisa de pelo menos um proprietário ativo.");
  }
}

function rethrowMemberConflict(error: unknown): never {
  const violation = getUniqueViolation(error);
  if (violation) {
    throw new AppError(409, MEMBER_ALREADY_EXISTS, "Esta pessoa já faz parte da equipe ou tem um convite pendente.");
  }
  throw error;
}

// -----------------------------------------------------------------------------
// Núcleo: adicionar alguém à empresa (convite da equipe ou criação pela plataforma)
// -----------------------------------------------------------------------------

export interface AddMemberParams {
  tenantId: string;
  tenantName: string;
  actor: Actor;
  email: string;
  name: string;
  roleKey: TeamRoleKey;
  storeId: string | null;
  client: ClientInfo;
  via: "team" | "platform";
}

/**
 * Executa dentro da transação do tenant. Devolve o vínculo e a função que envia
 * o e-mail — chamada só DEPOIS do commit (nada é enviado se a transação falhar).
 */
export async function addMember(db: TenantDb, params: AddMemberParams): Promise<{ member: MemberDto; notify: () => void }> {
  const storeId = params.roleKey === "OWNER" ? null : params.storeId;
  if (storeId) await assertStoreInTenant(db, params.tenantId, storeId);

  let user = await db.user.findUnique({
    where: { email: params.email },
    select: { id: true, name: true, email: true, passwordHash: true, status: true, deletedAt: true },
  });
  if (user && (user.status !== "ACTIVE" || user.deletedAt)) {
    throw new BusinessRuleError(USER_UNAVAILABLE, "Este e-mail pertence a uma conta desativada na plataforma.");
  }
  user ??= await db.user.create({
    data: { email: params.email, name: params.name, passwordHash: UNUSABLE_PASSWORD_HASH },
    select: { id: true, name: true, email: true, passwordHash: true, status: true, deletedAt: true },
  });

  const pending = !hasUsablePassword(user.passwordHash);
  const status: MembershipStatus = pending ? "INVITED" : "ACTIVE";
  const existing = await db.membership.findFirst({
    where: { userId: user.id, tenantId: params.tenantId },
    select: { id: true, status: true },
  });
  if (existing && existing.status !== "REVOKED") {
    throw new AppError(409, MEMBER_ALREADY_EXISTS, "Esta pessoa já faz parte da equipe ou tem um convite pendente.");
  }

  const membership = existing
    ? await db.membership.update({
        where: { id: existing.id },
        data: { roleKey: params.roleKey, storeId, status },
        select: memberSelect,
      })
    : await db.membership.create({
        data: { userId: user.id, tenantId: params.tenantId, roleKey: params.roleKey, storeId, status },
        select: memberSelect,
      });

  await auditTenant(db, params.tenantId, {
    actorUserId: params.actor.userId,
    action: AuditAction.MEMBERSHIP_CREATED,
    entityType: "membership",
    entityId: membership.id,
    metadata: { userId: user.id, roleKey: params.roleKey, storeId, status, reactivated: Boolean(existing), via: params.via },
    ipAddress: params.client.ipAddress,
  });

  const token = pending ? await issueUserToken(db, user.id, "INVITATION") : null;
  if (token) {
    await auditTenant(db, params.tenantId, {
      actorUserId: params.actor.userId,
      action: AuditAction.MEMBERSHIP_INVITATION_SENT,
      entityType: "membership",
      entityId: membership.id,
      ipAddress: params.client.ipAddress,
    });
  }

  const emailInput = {
    name: user.name,
    inviterName: params.actor.name,
    tenantName: params.tenantName,
    roleName: roleDefinition(params.roleKey).name,
  };
  const recipient = user.email;
  return {
    member: memberDto(membership),
    notify: () => deliverMail(recipient, token ? invitationEmail(emailInput, token) : addedToTeamEmail(emailInput)),
  };
}

// -----------------------------------------------------------------------------
// Casos de uso da equipe (exigem store.members.manage com acesso à empresa inteira)
// -----------------------------------------------------------------------------

export async function listMembers(access: TenantAccess, query: ListMembersQuery) {
  const where: Prisma.MembershipWhereInput = {
    tenantId: access.tenantId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.roleKey ? { roleKey: query.roleKey } : {}),
    ...(query.storeId ? { storeId: query.storeId } : {}),
  };
  const prisma = getPrisma();
  const [total, rows] = await Promise.all([
    prisma.membership.count({ where }),
    prisma.membership.findMany({
      where,
      select: memberSelect,
      orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
      ...toSkipTake(query),
    }),
  ]);
  return { items: rows.map(memberDto), meta: buildPageMeta(total, query) };
}

export async function inviteMember(
  access: TenantAccess,
  actor: Actor,
  input: InviteMemberInput,
  client: ClientInfo,
): Promise<MemberDto> {
  await enforceRateLimit(INVITES_PER_TENANT, access.tenantId, "Limite de convites por hora atingido para esta empresa.");
  let result: Awaited<ReturnType<typeof addMember>>;
  try {
    result = await withTenant(access.tenantId, async (db) => {
      const tenant = await db.tenant.findUniqueOrThrow({ where: { id: access.tenantId }, select: { name: true } });
      return addMember(db, {
        tenantId: access.tenantId,
        tenantName: tenant.name,
        actor,
        email: input.email,
        name: input.name,
        roleKey: input.roleKey,
        storeId: input.storeId ?? null,
        client,
        via: "team",
      });
    });
  } catch (error) {
    rethrowMemberConflict(error);
  }
  result.notify();
  return result.member;
}

async function findMember(db: TenantDb, tenantId: string, membershipId: string): Promise<MemberRow> {
  const member = await db.membership.findFirst({ where: { id: membershipId, tenantId }, select: memberSelect });
  if (!member) throw new NotFoundError("Membro não encontrado.");
  return member;
}

export async function updateMember(
  access: TenantAccess,
  membershipId: string,
  input: UpdateMemberInput,
  client: ClientInfo,
): Promise<MemberDto> {
  return withTenant(access.tenantId, async (db) => {
    await lockTenant(db, access.tenantId);
    const current = await findMember(db, access.tenantId, membershipId);
    if (current.status === "REVOKED") {
      throw new BusinessRuleError(MEMBERSHIP_REVOKED, "Este vínculo foi removido. Convide a pessoa novamente.");
    }

    const roleKey = input.roleKey ?? current.roleKey;
    const storeId = roleKey === "OWNER" ? null : input.storeId !== undefined ? input.storeId : current.storeId;
    if (storeId) await assertStoreInTenant(db, access.tenantId, storeId);
    if (current.roleKey === "OWNER" && current.status === "ACTIVE" && roleKey !== "OWNER") {
      await assertNotLastOwner(db, access.tenantId, current.id);
    }

    const updated = await db.membership.update({
      where: { id: current.id },
      data: { roleKey, storeId },
      select: memberSelect,
    });
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.MEMBERSHIP_UPDATED,
      entityType: "membership",
      entityId: current.id,
      metadata: {
        from: { roleKey: current.roleKey, storeId: current.storeId },
        to: { roleKey, storeId },
      },
      ipAddress: client.ipAddress,
    });
    return memberDto(updated);
  });
}

/** Remove o acesso imediatamente (as permissões são verificadas a cada requisição). */
export async function revokeMember(access: TenantAccess, membershipId: string, client: ClientInfo): Promise<void> {
  await withTenant(access.tenantId, async (db) => {
    await lockTenant(db, access.tenantId);
    const current = await findMember(db, access.tenantId, membershipId);
    if (current.status === "REVOKED") return;
    if (current.roleKey === "OWNER" && current.status === "ACTIVE") {
      await assertNotLastOwner(db, access.tenantId, current.id);
    }
    await db.membership.update({ where: { id: current.id }, data: { status: "REVOKED" } });
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.MEMBERSHIP_REVOKED,
      entityType: "membership",
      entityId: current.id,
      metadata: { userId: current.user.id, roleKey: current.roleKey, previousStatus: current.status },
      ipAddress: client.ipAddress,
    });
  });
}

/** Reenvia o convite (gera um link novo e invalida o anterior). */
export async function resendInvitation(
  access: TenantAccess,
  actor: Actor,
  membershipId: string,
  client: ClientInfo,
): Promise<void> {
  await enforceRateLimit(INVITES_PER_TENANT, access.tenantId, "Limite de convites por hora atingido para esta empresa.");
  const delivery = await withTenant(access.tenantId, async (db) => {
    const member = await findMember(db, access.tenantId, membershipId);
    if (member.status !== "INVITED") {
      throw new BusinessRuleError(MEMBERSHIP_NOT_PENDING, "Este membro não tem convite pendente.");
    }
    const tenant = await db.tenant.findUniqueOrThrow({ where: { id: access.tenantId }, select: { name: true } });
    const token = await issueUserToken(db, member.user.id, "INVITATION");
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.MEMBERSHIP_INVITATION_SENT,
      entityType: "membership",
      entityId: member.id,
      metadata: { resend: true },
      ipAddress: client.ipAddress,
    });
    return {
      email: member.user.email,
      message: invitationEmail(
        { name: member.user.name, inviterName: actor.name, tenantName: tenant.name, roleName: member.role.name },
        token,
      ),
    };
  });
  deliverMail(delivery.email, delivery.message);
}
