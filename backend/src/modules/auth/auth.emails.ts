import { getEnv } from "@/config/env";
import type { MailMessage } from "@/lib/mailer";

/**
 * E-mails transacionais da autenticação (texto + HTML simples, compatível com
 * qualquer cliente de e-mail). Todo conteúdo interpolado passa por escapeHtml.
 *
 * Os links levam o token no FRAGMENTO (#token=...): o navegador não envia o
 * fragmento ao servidor nem no Referer, então o token não aparece em logs.
 */

type Template = Omit<MailMessage, "to">;

const PLATFORM_NAME = "Food Commerce";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function frontendUrl(path: string, token?: string): string {
  const url = new URL(path, getEnv().FRONTEND_URL);
  if (token) url.hash = `token=${token}`;
  return url.toString();
}

interface LayoutInput {
  template: string;
  subject: string;
  greeting: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  footnote?: string;
}

function render(input: LayoutInput): Template {
  const text = [
    input.greeting,
    "",
    ...input.paragraphs.flatMap((paragraph) => [paragraph, ""]),
    ...(input.action ? [`${input.action.label}: ${input.action.url}`, ""] : []),
    ...(input.footnote ? [input.footnote, ""] : []),
    `— ${PLATFORM_NAME}`,
  ].join("\n");

  const button = input.action
    ? `<p style="margin:28px 0"><a href="${escapeHtml(input.action.url)}" style="background:#F59E0B;color:#171717;text-decoration:none;font-weight:700;padding:14px 24px;border-radius:999px;display:inline-block">${escapeHtml(input.action.label)}</a></p>
       <p style="font-size:13px;color:#57534e;word-break:break-all">Se o botão não funcionar, copie e cole no navegador:<br>${escapeHtml(input.action.url)}</p>`
    : "";

  const html = `<!doctype html>
<html lang="pt-BR"><body style="margin:0;background:#FFF8EE;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#171717">
  <div style="max-width:560px;margin:0 auto;padding:32px 20px">
    <p style="font-weight:800;font-size:18px;margin:0 0 24px">${PLATFORM_NAME}</p>
    <div style="background:#ffffff;border-radius:20px;padding:28px">
      <p style="margin:0 0 16px;font-size:16px">${escapeHtml(input.greeting)}</p>
      ${input.paragraphs.map((paragraph) => `<p style="margin:0 0 14px;line-height:1.55">${escapeHtml(paragraph)}</p>`).join("\n      ")}
      ${button}
      ${input.footnote ? `<p style="margin:20px 0 0;font-size:13px;color:#57534e">${escapeHtml(input.footnote)}</p>` : ""}
    </div>
  </div>
</body></html>`;

  return { template: input.template, subject: input.subject, text, html };
}

const IGNORE_NOTE = "Se você não fez esta solicitação, ignore este e-mail: nada será alterado.";

export function signupEmail(name: string, token: string): Template {
  return render({
    template: "auth.signup",
    subject: `Confirme seu e-mail — ${PLATFORM_NAME}`,
    greeting: `Olá, ${name}!`,
    paragraphs: [
      "Recebemos seu cadastro. Para confirmar que este e-mail é seu, crie sua senha pelo link abaixo.",
      "O link é pessoal e vale por 24 horas.",
    ],
    action: { label: "Confirmar e-mail e criar senha", url: frontendUrl("/definir-senha", token) },
    footnote: IGNORE_NOTE,
  });
}

export function existingAccountEmail(name: string): Template {
  return render({
    template: "auth.existing_account",
    subject: `Você já tem uma conta — ${PLATFORM_NAME}`,
    greeting: `Olá, ${name}!`,
    paragraphs: [
      "Alguém tentou criar uma conta com este e-mail, mas você já está cadastrado.",
      "Para entrar, use sua senha. Se não lembrar dela, você pode redefini-la.",
    ],
    action: { label: "Redefinir minha senha", url: frontendUrl("/recuperar-senha") },
    footnote: "Se não foi você, ignore este e-mail. Sua conta continua protegida.",
  });
}

export function passwordResetEmail(name: string, token: string): Template {
  return render({
    template: "auth.password_reset",
    subject: `Redefinição de senha — ${PLATFORM_NAME}`,
    greeting: `Olá, ${name}!`,
    paragraphs: [
      "Recebemos um pedido para redefinir a senha da sua conta.",
      "O link vale por 1 hora. Ao definir a nova senha, todas as sessões abertas serão encerradas.",
    ],
    action: { label: "Definir nova senha", url: frontendUrl("/definir-senha", token) },
    footnote: IGNORE_NOTE,
  });
}

export interface TeamEmailInput {
  name: string;
  inviterName: string;
  tenantName: string;
  roleName: string;
}

export function invitationEmail(input: TeamEmailInput, token: string): Template {
  return render({
    template: "members.invitation",
    subject: `Convite para a equipe de ${input.tenantName}`,
    greeting: `Olá, ${input.name}!`,
    paragraphs: [
      `${input.inviterName} convidou você para a equipe de ${input.tenantName} no ${PLATFORM_NAME}, com o perfil ${input.roleName}.`,
      "Para aceitar, crie sua senha pelo link abaixo. O convite vale por 7 dias.",
    ],
    action: { label: "Aceitar convite", url: frontendUrl("/definir-senha", token) },
    footnote: "Se você não esperava este convite, ignore este e-mail.",
  });
}

export function addedToTeamEmail(input: TeamEmailInput): Template {
  return render({
    template: "members.added",
    subject: `Você agora faz parte da equipe de ${input.tenantName}`,
    greeting: `Olá, ${input.name}!`,
    paragraphs: [
      `${input.inviterName} adicionou você à equipe de ${input.tenantName}, com o perfil ${input.roleName}.`,
      "Entre com sua conta de sempre para acessar o painel.",
    ],
    action: { label: "Entrar no painel", url: frontendUrl("/entrar") },
  });
}
