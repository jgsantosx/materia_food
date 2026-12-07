import "dotenv/config";

import { parseArgs } from "node:util";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword, hasUsablePassword } from "../src/modules/auth/password";
import { emailSchema, passwordSchema, personNameSchema } from "../src/shared/validators/common";

/**
 * Cria (ou promove) o administrador da plataforma (SUPER_ADMIN).
 *
 *   npm run admin:create -- --email voce@empresa.com.br --name "Seu Nome"
 *   echo "$SENHA" | npm run admin:create -- --email ... --name ... --password-stdin
 *
 * • Conta nova: a senha é digitada no terminal (sem eco) ou lida do stdin —
 *   nunca por argumento (ficaria no histórico do shell e na lista de processos).
 * • Conta existente: apenas recebe o papel SUPER_ADMIN; a senha não muda.
 * A plataforma não tem cadastro público de administradores: este comando exige
 * acesso ao servidor e ao banco.
 */

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    "password-stdin": { type: "boolean", default: false },
  },
});

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const finish = (error?: Error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (input: string) => {
      for (const char of input) {
        if (char === "\r" || char === "\n" || char === "\u0004") return finish();
        if (char === "\u0003") return finish(new Error("Cancelado."));
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.on("data", onData);
  });
}

async function readPassword(): Promise<string> {
  if (values["password-stdin"]) return readStdin();
  if (!process.stdin.isTTY) fail("Sem terminal interativo: use --password-stdin.");
  const first = await promptHidden("Senha: ");
  const second = await promptHidden("Confirme a senha: ");
  if (first !== second) fail("As senhas não conferem.");
  return first;
}

const email = emailSchema.safeParse(values.email ?? "");
const name = personNameSchema.safeParse(values.name ?? "");
if (!email.success) fail("Informe um e-mail válido com --email.");
if (!name.success) fail('Informe o nome com --name "Nome Sobrenome".');

const connectionString = process.env.DATABASE_URL || process.env.DATABASE_MIGRATION_URL;
if (!connectionString) fail("Defina DATABASE_URL (ex.: backend/.env).");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

try {
  const role = await prisma.role.findUnique({ where: { key: "SUPER_ADMIN" }, select: { id: true } });
  if (!role) fail("Papéis não encontrados. Rode antes: npm run db:seed");

  const existing = await prisma.user.findUnique({
    where: { email: email.data },
    select: { id: true, passwordHash: true, memberships: { where: { tenantId: null }, select: { id: true, status: true } } },
  });

  if (existing?.memberships.some((membership) => membership.status === "ACTIVE")) {
    console.log(`✓ ${email.data} já é administrador da plataforma. Nada foi alterado.`);
  } else {
    let passwordHash: string | null = null;
    if (!existing || !hasUsablePassword(existing.passwordHash)) {
      const password = passwordSchema.safeParse(await readPassword());
      if (!password.success) fail(password.error.issues[0]?.message ?? "Senha inválida.");
      if (password.data.trim().toLowerCase() === email.data) fail("A senha não pode ser igual ao e-mail.");
      passwordHash = await hashPassword(password.data);
    }

    await prisma.$transaction(async (tx) => {
      const now = new Date();
      const user = existing
        ? await tx.user.update({
            where: { id: existing.id },
            data: passwordHash ? { passwordHash, emailVerifiedAt: now } : {},
            select: { id: true },
          })
        : await tx.user.create({
            data: { email: email.data, name: name.data, passwordHash: passwordHash as string, emailVerifiedAt: now },
            select: { id: true },
          });

      const platformMembership = existing?.memberships[0];
      const membership = platformMembership
        ? await tx.membership.update({ where: { id: platformMembership.id }, data: { status: "ACTIVE" }, select: { id: true } })
        : await tx.membership.create({
            data: { userId: user.id, roleKey: "SUPER_ADMIN", tenantId: null, status: "ACTIVE" },
            select: { id: true },
          });

      await tx.auditLog.create({
        data: {
          tenantId: null,
          actorUserId: null,
          action: "membership.created",
          entityType: "membership",
          entityId: membership.id,
          metadata: { userId: user.id, roleKey: "SUPER_ADMIN", via: "cli" },
        },
      });
    });
    console.log(`✓ ${email.data} agora é administrador da plataforma.${existing ? " (conta existente)" : ""}`);
  }
} finally {
  await prisma.$disconnect();
}
