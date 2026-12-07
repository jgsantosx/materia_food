import { afterAll, beforeEach } from "vitest";

import { POST as loginRoute } from "@/app/api/v1/auth/login/route";
import { POST as createTenantRoute } from "@/app/api/v1/tenants/route";
import type { RoleKey } from "@/generated/prisma/enums";
import { setMailer } from "@/lib/mailer";
import { hashPassword } from "@/modules/auth/password";
import { getPrisma, disconnectPrisma } from "@/shared/database/prisma";
import { drainBackgroundJobs } from "@/shared/jobs/background";
import { resetRateLimitStateForTests } from "@/shared/security/rate-limit";

import { call, TestMailbox } from "./api";
import { createOwnerClient, truncateAll } from "./db";

/**
 * Atores dos testes de API: usuários reais (senha Argon2), sessões criadas pelo
 * login de verdade e empresas criadas pelo onboarding de verdade.
 */

export const PASSWORD = "senha-forte-de-teste-123";

/** Registra os hooks padrão de um arquivo de testes de API e devolve a caixa de e-mail. */
export function useApiTestEnvironment(): TestMailbox {
  const mailbox = new TestMailbox();
  const owner = createOwnerClient();

  beforeEach(async () => {
    await drainBackgroundJobs();
    await truncateAll(owner);
    resetRateLimitStateForTests();
    mailbox.clear();
    setMailer(mailbox);
  });

  afterAll(async () => {
    await drainBackgroundJobs();
    setMailer(undefined);
    await Promise.all([owner.$disconnect(), disconnectPrisma()]);
  });

  return mailbox;
}

let sequence = 0;
export function uniqueEmail(prefix = "pessoa"): string {
  sequence += 1;
  return `${prefix}.${sequence}.${Date.now()}@exemplo.com.br`;
}

/** Usuário ativo com senha definida e e-mail confirmado. */
export async function createUser(email = uniqueEmail(), name = "Pessoa de Teste", password = PASSWORD) {
  return getPrisma().user.create({
    data: { email, name, passwordHash: await hashPassword(password), emailVerifiedAt: new Date() },
    select: { id: true, email: true, name: true },
  });
}

export async function login(email: string, password = PASSWORD): Promise<string> {
  const response = await call(loginRoute, "POST", "/api/v1/auth/login", { body: { email, password } });
  if (response.status !== 200 || !response.sessionCookie) {
    throw new Error(`login falhou (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response.sessionCookie;
}

export interface TenantFixture {
  owner: { id: string; email: string; name: string };
  cookie: string;
  tenantId: string;
  storeId: string;
  ownerMembershipId: string;
}

/** Proprietário logado + empresa + primeira loja, pelo fluxo real de onboarding. */
export async function createTenantFixture(slug: string): Promise<TenantFixture> {
  const owner = await createUser(uniqueEmail(`dono-${slug}`), `Dono ${slug}`);
  const cookie = await login(owner.email);
  const response = await call(createTenantRoute, "POST", "/api/v1/tenants", {
    cookie,
    body: { name: `Empresa ${slug}`, store: { name: `Loja ${slug}`, slug } },
  });
  if (response.status !== 201) throw new Error(`onboarding falhou: ${JSON.stringify(response.body)}`);
  return {
    owner,
    cookie,
    tenantId: response.body.data.tenant.id,
    storeId: response.body.data.store.id,
    ownerMembershipId: response.body.data.membership.id,
  };
}

/** Vínculo direto no banco (atalho para montar matrizes de papéis). */
export async function addMembership(
  tenantId: string,
  userId: string,
  roleKey: Exclude<RoleKey, "SUPER_ADMIN" | "CUSTOMER">,
  storeId: string | null = null,
) {
  return getPrisma().membership.create({
    data: { tenantId, userId, roleKey, storeId, status: "ACTIVE" },
    select: { id: true },
  });
}

/** Membro logado com o papel informado. */
export async function memberWithRole(
  tenantId: string,
  roleKey: Exclude<RoleKey, "SUPER_ADMIN" | "CUSTOMER">,
  storeId: string | null = null,
) {
  const user = await createUser(uniqueEmail(roleKey.toLowerCase()), `Membro ${roleKey}`);
  const membership = await addMembership(tenantId, user.id, roleKey, storeId);
  return { user, membershipId: membership.id, cookie: await login(user.email) };
}

/** Administrador da plataforma logado. */
export async function superAdmin() {
  const user = await createUser(uniqueEmail("admin"), "Admin da Plataforma");
  await getPrisma().membership.create({ data: { userId: user.id, roleKey: "SUPER_ADMIN", tenantId: null } });
  return { user, cookie: await login(user.email) };
}
