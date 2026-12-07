import { describe, expect, it } from "vitest";

import { POST as loginRoute } from "@/app/api/v1/auth/login/route";
import { POST as logoutRoute } from "@/app/api/v1/auth/logout/route";
import { POST as changePasswordRoute } from "@/app/api/v1/auth/password/change/route";
import { POST as forgotRoute } from "@/app/api/v1/auth/password/forgot/route";
import { POST as setPasswordRoute } from "@/app/api/v1/auth/password/set/route";
import { DELETE as revokeSessionRoute } from "@/app/api/v1/auth/sessions/[sessionId]/route";
import { DELETE as revokeOthersRoute, GET as sessionsRoute } from "@/app/api/v1/auth/sessions/route";
import { POST as signupRoute } from "@/app/api/v1/auth/signup/route";
import { POST as inspectRoute } from "@/app/api/v1/auth/tokens/inspect/route";
import { GET as meRoute } from "@/app/api/v1/me/route";
import { getPrisma } from "@/shared/database/prisma";
import { drainBackgroundJobs } from "@/shared/jobs/background";

import { call } from "../helpers/api";
import { createUser, login, PASSWORD, uniqueEmail, useApiTestEnvironment } from "../helpers/actors";

const mailbox = useApiTestEnvironment();

const NEW_PASSWORD = "outra-senha-bem-forte-456";

async function me(cookie: string | null) {
  return call(meRoute, "GET", "/api/v1/me", { cookie });
}

/** `typedEmail`: como o usuário digitou; `email`: endereço normalizado que recebe a mensagem. */
async function signupAndGetToken(email: string, name = "Maria Souza", typedEmail = email) {
  const response = await call(signupRoute, "POST", "/api/v1/auth/signup", { body: { name, email: typedEmail } });
  expect(response.status).toBe(202);
  await drainBackgroundJobs();
  return mailbox.tokenFor(email);
}

describe("cadastro (sem senha) + definição de senha pelo link do e-mail", () => {
  it("cria a conta sem senha, envia o link e só autentica após o e-mail confirmado", async () => {
    const email = uniqueEmail("maria");
    const token = await signupAndGetToken(email, "Maria Souza", ` ${email.toUpperCase()} `);

    expect(mailbox.last(email).template).toBe("auth.signup");
    expect(mailbox.last(email).text).toContain("/definir-senha#token=");
    // Conta criada, mas sem senha utilizável: login impossível.
    const user = await getPrisma().user.findUniqueOrThrow({ where: { email } });
    expect(user.passwordHash).toBe("!");
    expect(user.emailVerifiedAt).toBeNull();
    expect((await call(loginRoute, "POST", "/api/v1/auth/login", { body: { email, password: PASSWORD } })).status).toBe(401);

    const inspected = await call(inspectRoute, "POST", "/api/v1/auth/tokens/inspect", { body: { token } });
    expect(inspected.body.data).toMatchObject({ purpose: "SIGNUP", email, name: "Maria Souza" });

    const weak = await call(setPasswordRoute, "POST", "/api/v1/auth/password/set", { body: { token, password: "curta" } });
    expect(weak.status).toBe(400);

    const done = await call(setPasswordRoute, "POST", "/api/v1/auth/password/set", { body: { token, password: PASSWORD } });
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({ purpose: "SIGNUP", user: { email } });
    expect(done.body.data.user.emailVerifiedAt).not.toBeNull();
    expect(done.body.data.user).not.toHaveProperty("passwordHash");

    const setCookie = done.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/^fc_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/);
    expect((await me(done.sessionCookie)).body.data.user.email).toBe(email);

    // Link de uso único.
    const reused = await call(setPasswordRoute, "POST", "/api/v1/auth/password/set", { body: { token, password: NEW_PASSWORD } });
    expect(reused.status).toBe(400);
    expect(reused.body.error.code).toBe("TOKEN_INVALID");
  });

  it("e-mail já cadastrado: mesma resposta 202, aviso de conta existente e nenhum link de senha", async () => {
    const user = await createUser();
    const response = await call(signupRoute, "POST", "/api/v1/auth/signup", { body: { name: "Outra Pessoa", email: user.email } });
    expect(response.status).toBe(202);
    await drainBackgroundJobs();
    expect(mailbox.to(user.email).map((m) => m.template)).toEqual(["auth.existing_account"]);
    expect(mailbox.last(user.email).text).not.toContain("#token=");
    expect(await getPrisma().userToken.count()).toBe(0);
  });

  it("recusa senha igual ao e-mail e link expirado", async () => {
    const email = uniqueEmail();
    const token = await signupAndGetToken(email);
    const sameAsEmail = await call(setPasswordRoute, "POST", "/api/v1/auth/password/set", { body: { token, password: email } });
    expect(sameAsEmail.status).toBe(400);

    await getPrisma().userToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 5000) } });
    const expired = await call(setPasswordRoute, "POST", "/api/v1/auth/password/set", { body: { token, password: PASSWORD } });
    expect(expired.body.error.code).toBe("TOKEN_INVALID");
  });

  it("limita e-mails por endereço (evita bombardeio) sem mudar a resposta", async () => {
    const email = uniqueEmail();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await call(signupRoute, "POST", "/api/v1/auth/signup", { body: { name: "Ana Lima", email } });
      expect(response.status).toBe(202);
    }
    await drainBackgroundJobs();
    expect(mailbox.to(email)).toHaveLength(3);
  });
});

describe("login e sessão", () => {
  it("autentica, cria sessão com IP/user-agent e registra auditoria sem dados pessoais", async () => {
    const user = await createUser();
    const response = await call(loginRoute, "POST", "/api/v1/auth/login", {
      body: { email: user.email.toUpperCase(), password: PASSWORD },
      headers: { "user-agent": "Vitest/4" },
    });
    expect(response.status).toBe(200);
    expect(response.body.data.user.id).toBe(user.id);

    const session = await getPrisma().session.findFirstOrThrow({ where: { userId: user.id } });
    expect(session).toMatchObject({ ipAddress: "203.0.113.10", userAgent: "Vitest/4", revokedAt: null });
    // O banco guarda só o HMAC do token.
    expect(session.tokenHash).toHaveLength(64);
    expect(response.sessionCookie).not.toContain(session.tokenHash);

    const audit = await getPrisma().auditLog.findFirstOrThrow({ where: { action: "auth.login" } });
    expect(audit).toMatchObject({ tenantId: null, actorUserId: user.id });
    expect(JSON.stringify(audit)).not.toContain(user.email);
  });

  it("senha errada e e-mail inexistente recebem a mesma resposta", async () => {
    const user = await createUser();
    const wrong = await call(loginRoute, "POST", "/api/v1/auth/login", { body: { email: user.email, password: "senha-errada-123" } });
    const unknown = await call(loginRoute, "POST", "/api/v1/auth/login", { body: { email: uniqueEmail(), password: "senha-errada-123" } });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it("bloqueia força bruta por conta (429 + Retry-After), inclusive com a senha certa", async () => {
    const user = await createUser();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await call(loginRoute, "POST", "/api/v1/auth/login", {
        body: { email: user.email, password: `tentativa-${attempt}-xyz` },
        ip: `198.51.100.${attempt}`, // IPs diferentes: o limite por conta vale mesmo assim
      });
      expect(response.status).toBe(401);
    }
    const blocked = await call(loginRoute, "POST", "/api/v1/auth/login", { body: { email: user.email, password: PASSWORD } });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("bloqueia força bruta por IP contra várias contas", async () => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await call(loginRoute, "POST", "/api/v1/auth/login", { body: { email: uniqueEmail(), password: "x-senha-qualquer" }, ip: "192.0.2.77" });
    }
    const blocked = await call(loginRoute, "POST", "/api/v1/auth/login", { body: { email: uniqueEmail(), password: "x" }, ip: "192.0.2.77" });
    expect(blocked.status).toBe(429);
  });

  it("logout revoga a sessão no servidor e apaga o cookie", async () => {
    const user = await createUser();
    const cookie = await login(user.email);
    const response = await call(logoutRoute, "POST", "/api/v1/auth/logout", { cookie });
    expect(response.status).toBe(204);
    expect(response.clearedCookie).toBe(true);

    const after = await me(cookie);
    expect(after.status).toBe(401);
    expect(after.clearedCookie).toBe(true);
    // Idempotente: sem sessão também responde 204.
    expect((await call(logoutRoute, "POST", "/api/v1/auth/logout")).status).toBe(204);
  });

  it("sessão expirada, usuário desativado ou cookie forjado → 401", async () => {
    const user = await createUser();
    const cookie = await login(user.email);
    expect((await me(cookie)).status).toBe(200);

    await getPrisma().session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await me(cookie)).status).toBe(401);

    const fresh = await login(user.email);
    await getPrisma().user.update({ where: { id: user.id }, data: { status: "DISABLED" } });
    expect((await me(fresh)).status).toBe(401);

    expect((await me("fc_session=" + "A".repeat(43))).status).toBe(401);
    expect((await me("fc_session=nao-e-um-token")).status).toBe(401);
    expect((await me(null)).status).toBe(401);
  });

  it("lista sessões e encerra apenas as do próprio usuário", async () => {
    const user = await createUser();
    const other = await createUser();
    const first = await login(user.email);
    const second = await login(user.email);
    await login(other.email);

    const sessions = await call(sessionsRoute, "GET", "/api/v1/auth/sessions", { cookie: second });
    expect(sessions.body.data).toHaveLength(2);
    expect(sessions.body.data.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

    const otherSession = await getPrisma().session.findFirstOrThrow({ where: { userId: other.id } });
    const foreign = await call(revokeSessionRoute, "DELETE", `/api/v1/auth/sessions/${otherSession.id}`, {
      cookie: second,
      params: { sessionId: otherSession.id },
    });
    expect(foreign.status).toBe(404);
    expect((await getPrisma().session.findUniqueOrThrow({ where: { id: otherSession.id } })).revokedAt).toBeNull();

    const revokeOthers = await call(revokeOthersRoute, "DELETE", "/api/v1/auth/sessions", { cookie: second });
    expect(revokeOthers.body.data).toEqual({ revoked: 1 });
    expect((await me(first)).status).toBe(401);
    expect((await me(second)).status).toBe(200);
  });
});

describe("senha", () => {
  it("recuperação: mesma resposta para e-mail inexistente; o link redefine a senha e encerra todas as sessões", async () => {
    const user = await createUser();
    const oldSession = await login(user.email);

    const unknown = await call(forgotRoute, "POST", "/api/v1/auth/password/forgot", { body: { email: uniqueEmail() } });
    const known = await call(forgotRoute, "POST", "/api/v1/auth/password/forgot", { body: { email: user.email } });
    expect([unknown.status, known.status]).toEqual([202, 202]);
    expect(unknown.body).toEqual(known.body);
    await drainBackgroundJobs();
    expect(mailbox.messages).toHaveLength(1);
    expect(mailbox.last(user.email).template).toBe("auth.password_reset");

    const token = mailbox.tokenFor(user.email);
    const reset = await call(setPasswordRoute, "POST", "/api/v1/auth/password/set", { body: { token, password: NEW_PASSWORD } });
    expect(reset.status).toBe(200);
    expect(reset.body.data.purpose).toBe("PASSWORD_RESET");

    expect((await me(oldSession)).status).toBe(401);
    expect((await me(reset.sessionCookie)).status).toBe(200);
    expect((await call(loginRoute, "POST", "/api/v1/auth/login", { body: { email: user.email, password: PASSWORD } })).status).toBe(401);
    await login(user.email, NEW_PASSWORD);
  });

  it("um link novo invalida o anterior", async () => {
    const user = await createUser();
    await call(forgotRoute, "POST", "/api/v1/auth/password/forgot", { body: { email: user.email } });
    await drainBackgroundJobs();
    const firstToken = mailbox.tokenFor(user.email);
    await call(forgotRoute, "POST", "/api/v1/auth/password/forgot", { body: { email: user.email } });
    await drainBackgroundJobs();
    const secondToken = mailbox.tokenFor(user.email);

    const old = await call(setPasswordRoute, "POST", "/api/v1/auth/password/set", { body: { token: firstToken, password: NEW_PASSWORD } });
    expect(old.body.error.code).toBe("TOKEN_INVALID");
    expect((await call(setPasswordRoute, "POST", "/api/v1/auth/password/set", { body: { token: secondToken, password: NEW_PASSWORD } })).status).toBe(200);
  });

  it("alteração exige a senha atual e encerra as OUTRAS sessões", async () => {
    const user = await createUser();
    const other = await login(user.email);
    const current = await login(user.email);

    const wrong = await call(changePasswordRoute, "POST", "/api/v1/auth/password/change", {
      cookie: current,
      body: { currentPassword: "nao-e-a-senha-atual", newPassword: NEW_PASSWORD },
    });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.code).toBe("INVALID_CURRENT_PASSWORD");

    const changed = await call(changePasswordRoute, "POST", "/api/v1/auth/password/change", {
      cookie: current,
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(changed.status).toBe(200);
    expect(changed.body.data).toEqual({ revoked: 1 });
    expect((await me(current)).status).toBe(200);
    expect((await me(other)).status).toBe(401);
    await login(user.email, NEW_PASSWORD);
  });

  it("sem sessão não altera senha (401)", async () => {
    const response = await call(changePasswordRoute, "POST", "/api/v1/auth/password/change", {
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(response.status).toBe(401);
  });
});
