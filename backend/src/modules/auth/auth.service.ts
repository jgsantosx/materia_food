import type { UserTokenPurpose } from "@/generated/prisma/enums";
import { logger } from "@/lib/logger";
import { AuditAction, auditPlatform } from "@/modules/audit/audit.service";
import { getPrisma } from "@/shared/database/prisma";
import { withPlatform } from "@/shared/database/tenant-context";
import { AppError, getUniqueViolation, NotFoundError, ValidationError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";
import { consumeRateLimit, enforceRateLimit, resetRateLimit } from "@/shared/security/rate-limit";

import { AUTH_RATE_LIMITS } from "./auth.config";
import { userDto, userDtoSelect, type UserDto } from "./auth.dto";
import { existingAccountEmail, passwordResetEmail, signupEmail } from "./auth.emails";
import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  SetPasswordInput,
  SignupInput,
} from "./auth.schemas";
import type { AuthContext } from "./auth.types";
import { deliverMail } from "./mail-delivery";
import {
  burnPasswordVerification,
  hashPassword,
  hasUsablePassword,
  needsRehash,
  UNUSABLE_PASSWORD_HASH,
  verifyPassword,
} from "./password";
import {
  createSession,
  listActiveSessions,
  revokeSession,
  revokeUserSessions,
  type IssuedSession,
} from "./session.service";
import { findValidUserToken, invalidTokenError, issueUserToken } from "./user-tokens";

/**
 * Casos de uso de autenticação.
 *
 * Contra enumeração de contas: cadastro e "esqueci a senha" respondem sempre o
 * mesmo 202; o login falha com a mesma mensagem para e-mail inexistente e senha
 * errada (e gasta o mesmo tempo de Argon2); e-mails são enviados em segundo plano.
 *
 * Contra pré-sequestro de conta: o cadastro NÃO recebe senha. A senha só é
 * definida pelo link enviado ao e-mail, portanto sempre por quem controla o e-mail.
 */

const log = logger.child({ module: "auth" });

export interface AuthResult {
  session: IssuedSession;
  user: UserDto;
}

const INVALID_CREDENTIALS = "INVALID_CREDENTIALS";
const INVALID_CURRENT_PASSWORD = "INVALID_CURRENT_PASSWORD";

function ipKey(client: ClientInfo): string {
  return client.ipAddress ?? "unknown";
}

function assertPasswordDiffersFromEmail(password: string, email: string, field: string): void {
  if (password.trim().toLowerCase() === email) {
    throw new ValidationError("Dados inválidos.", [
      { location: "body", path: field, message: "a senha não pode ser igual ao e-mail" },
    ]);
  }
}

// -----------------------------------------------------------------------------
// Cadastro e links por e-mail
// -----------------------------------------------------------------------------

/** Inicia o cadastro: cria a conta sem senha e envia o link de confirmação. Sempre 202. */
export async function signup(input: SignupInput, client: ClientInfo): Promise<void> {
  await enforceRateLimit(AUTH_RATE_LIMITS.signupByIp, ipKey(client));

  const existing = await getPrisma().user.findUnique({
    where: { email: input.email },
    select: { id: true, name: true, passwordHash: true, status: true, deletedAt: true },
  });
  if (existing && (existing.status !== "ACTIVE" || existing.deletedAt)) return;

  const { allowed } = await consumeRateLimit(AUTH_RATE_LIMITS.mailByAddress, input.email);
  if (!allowed) return;

  if (existing && hasUsablePassword(existing.passwordHash)) {
    deliverMail(input.email, existingAccountEmail(existing.name));
    return;
  }

  let issued: { token: string; name: string };
  try {
    issued = await withPlatform(async (db) => {
      const user =
        existing ??
        (await db.user.create({
          data: { email: input.email, name: input.name, passwordHash: UNUSABLE_PASSWORD_HASH },
          select: { id: true, name: true },
        }));
      const token = await issueUserToken(db, user.id, "SIGNUP");
      if (!existing) {
        await auditPlatform(db, {
          actorUserId: user.id,
          action: AuditAction.AUTH_SIGNUP_REQUESTED,
          entityType: "user",
          entityId: user.id,
          ipAddress: client.ipAddress,
        });
      }
      return { token, name: user.name };
    });
  } catch (error) {
    // Cadastro simultâneo do mesmo e-mail: o outro pedido já criou a conta.
    if (getUniqueViolation(error)) return;
    throw error;
  }
  deliverMail(input.email, signupEmail(issued.name, issued.token));
}

/** Envia o link de redefinição de senha, se a conta existir. Sempre 202. */
export async function requestPasswordReset(input: ForgotPasswordInput, client: ClientInfo): Promise<void> {
  await enforceRateLimit(AUTH_RATE_LIMITS.forgotByIp, ipKey(client));

  const user = await getPrisma().user.findUnique({
    where: { email: input.email },
    select: { id: true, name: true, status: true, deletedAt: true },
  });
  if (!user || user.status !== "ACTIVE" || user.deletedAt) return;

  const { allowed } = await consumeRateLimit(AUTH_RATE_LIMITS.mailByAddress, input.email);
  if (!allowed) return;

  const token = await withPlatform((db) => issueUserToken(db, user.id, "PASSWORD_RESET"));
  deliverMail(input.email, passwordResetEmail(user.name, token));
}

/** Informa para que serve um link (a tela mostra o texto certo antes de pedir a senha). */
export async function inspectUserToken(token: string, client: ClientInfo) {
  await enforceRateLimit(AUTH_RATE_LIMITS.tokenByIp, ipKey(client));
  const record = await findValidUserToken(getPrisma(), token);
  return {
    purpose: record.purpose,
    email: record.user.email,
    name: record.user.name,
    expiresAt: record.expiresAt.toISOString(),
  };
}

/**
 * Consome um link (cadastro, convite ou recuperação) e define a senha.
 * Efeitos, atômicos: e-mail confirmado, todos os links pendentes invalidados,
 * todas as sessões anteriores encerradas, convites pendentes ativados e uma
 * sessão nova criada (o usuário já sai logado).
 */
export async function setPasswordWithToken(
  input: SetPasswordInput,
  client: ClientInfo,
): Promise<AuthResult & { purpose: UserTokenPurpose }> {
  await enforceRateLimit(AUTH_RATE_LIMITS.tokenByIp, ipKey(client));

  const preview = await findValidUserToken(getPrisma(), input.token);
  assertPasswordDiffersFromEmail(input.password, preview.user.email, "password");
  const passwordHash = await hashPassword(input.password); // fora da transação (Argon2 é lento)

  return withPlatform(async (db) => {
    const now = new Date();
    const consumed = await db.userToken.updateMany({
      where: { id: preview.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (consumed.count !== 1) throw invalidTokenError(); // usado em paralelo por outra requisição

    const userId = preview.user.id;
    await db.userToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
    const user = await db.user.update({
      where: { id: userId },
      data: { passwordHash, emailVerifiedAt: preview.user.emailVerifiedAt ?? now, lastLoginAt: now },
      select: userDtoSelect,
    });
    const revokedSessions = await revokeUserSessions(db, userId);
    const activated = await db.membership.updateMany({
      where: { userId, status: "INVITED" },
      data: { status: "ACTIVE" },
    });
    const session = await createSession(db, userId, client);

    await auditPlatform(db, {
      actorUserId: userId,
      action: AuditAction.AUTH_PASSWORD_SET,
      entityType: "user",
      entityId: userId,
      metadata: { purpose: preview.purpose, revokedSessions, membershipsActivated: activated.count },
      ipAddress: client.ipAddress,
    });
    return { session, user: userDto(user), purpose: preview.purpose };
  });
}

// -----------------------------------------------------------------------------
// Login, logout e senha
// -----------------------------------------------------------------------------

export async function login(input: LoginInput, client: ClientInfo): Promise<AuthResult> {
  await enforceRateLimit(
    AUTH_RATE_LIMITS.loginByIp,
    ipKey(client),
    "Muitas tentativas de login a partir desta rede. Aguarde alguns minutos.",
  );
  await enforceRateLimit(
    AUTH_RATE_LIMITS.loginByEmail,
    input.email,
    "Muitas tentativas de login para esta conta. Aguarde alguns minutos ou redefina sua senha.",
  );

  const user = await getPrisma().user.findUnique({
    where: { email: input.email },
    select: { ...userDtoSelect, passwordHash: true, status: true, deletedAt: true },
  });

  let valid = false;
  if (user && hasUsablePassword(user.passwordHash)) {
    valid = await verifyPassword(user.passwordHash, input.password);
  } else {
    await burnPasswordVerification(input.password);
  }

  if (!user || !valid || user.status !== "ACTIVE" || user.deletedAt) {
    log.info("auth.login_failed", { userId: user?.id ?? null, ipAddress: client.ipAddress });
    throw new AppError(401, INVALID_CREDENTIALS, "E-mail ou senha incorretos.");
  }

  await resetRateLimit(AUTH_RATE_LIMITS.loginByEmail, input.email);
  const upgradedHash = needsRehash(user.passwordHash) ? await hashPassword(input.password) : null;

  return withPlatform(async (db) => {
    const session = await createSession(db, user.id, client);
    await db.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date(), ...(upgradedHash ? { passwordHash: upgradedHash } : {}) },
    });
    await auditPlatform(db, {
      actorUserId: user.id,
      action: AuditAction.AUTH_LOGIN,
      entityType: "session",
      entityId: session.sessionId,
      ipAddress: client.ipAddress,
    });
    return { session, user: userDto(user) };
  });
}

export async function logout(auth: AuthContext | null, client: ClientInfo): Promise<void> {
  if (!auth) return;
  await withPlatform(async (db) => {
    if (!(await revokeSession(db, auth.userId, auth.sessionId))) return;
    await auditPlatform(db, {
      actorUserId: auth.userId,
      action: AuditAction.AUTH_LOGOUT,
      entityType: "session",
      entityId: auth.sessionId,
      ipAddress: client.ipAddress,
    });
  });
}

/** Troca a senha e encerra todas as OUTRAS sessões (a atual continua). */
export async function changePassword(
  auth: AuthContext,
  input: ChangePasswordInput,
  client: ClientInfo,
): Promise<{ revoked: number }> {
  await enforceRateLimit(AUTH_RATE_LIMITS.passwordChangeByUser, auth.userId);

  const user = await getPrisma().user.findUniqueOrThrow({
    where: { id: auth.userId },
    select: { email: true, passwordHash: true },
  });
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw new AppError(422, INVALID_CURRENT_PASSWORD, "A senha atual está incorreta.", {
      details: [{ location: "body", path: "currentPassword", message: "senha atual incorreta" }],
    });
  }
  assertPasswordDiffersFromEmail(input.newPassword, user.email, "newPassword");
  const passwordHash = await hashPassword(input.newPassword);

  return withPlatform(async (db) => {
    await db.user.update({ where: { id: auth.userId }, data: { passwordHash } });
    await db.userToken.updateMany({
      where: { userId: auth.userId, purpose: "PASSWORD_RESET", usedAt: null },
      data: { usedAt: new Date() },
    });
    const revoked = await revokeUserSessions(db, auth.userId, { exceptSessionId: auth.sessionId });
    await auditPlatform(db, {
      actorUserId: auth.userId,
      action: AuditAction.AUTH_PASSWORD_CHANGED,
      entityType: "user",
      entityId: auth.userId,
      metadata: { revokedSessions: revoked },
      ipAddress: client.ipAddress,
    });
    return { revoked };
  });
}

// -----------------------------------------------------------------------------
// Sessões do próprio usuário
// -----------------------------------------------------------------------------

export async function listSessions(auth: AuthContext) {
  const sessions = await listActiveSessions(auth.userId);
  return sessions.map((session) => ({
    id: session.id,
    current: session.id === auth.sessionId,
    ipAddress: session.ipAddress,
    userAgent: session.userAgent,
    createdAt: session.createdAt.toISOString(),
    lastUsedAt: session.lastUsedAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
  }));
}

/** Encerra uma sessão do próprio usuário. Sessão de outro usuário → 404. */
export async function revokeOwnSession(
  auth: AuthContext,
  sessionId: string,
  client: ClientInfo,
): Promise<{ current: boolean }> {
  const revoked = await withPlatform(async (db) => {
    if (!(await revokeSession(db, auth.userId, sessionId))) return false;
    await auditPlatform(db, {
      actorUserId: auth.userId,
      action: AuditAction.AUTH_SESSIONS_REVOKED,
      entityType: "session",
      entityId: sessionId,
      ipAddress: client.ipAddress,
    });
    return true;
  });
  if (!revoked) throw new NotFoundError("Sessão não encontrada.");
  return { current: sessionId === auth.sessionId };
}

export async function revokeOtherSessions(auth: AuthContext, client: ClientInfo): Promise<{ revoked: number }> {
  return withPlatform(async (db) => {
    const revoked = await revokeUserSessions(db, auth.userId, { exceptSessionId: auth.sessionId });
    await auditPlatform(db, {
      actorUserId: auth.userId,
      action: AuditAction.AUTH_SESSIONS_REVOKED,
      entityType: "user",
      entityId: auth.userId,
      metadata: { revoked, scope: "others" },
      ipAddress: client.ipAddress,
    });
    return { revoked };
  });
}
