import { createTransport } from "nodemailer";

import { getEnv } from "@/config/env";
import { logger } from "@/lib/logger";

/**
 * E-mail transacional via SMTP (nodemailer).
 *
 * Por que SMTP: funciona com qualquer provedor (Amazon SES, Mailgun, Postmark,
 * Brevo, Google Workspace…) sem acoplar a plataforma a uma API proprietária.
 * Em desenvolvimento, o Mailpit (docker-compose.dev.yml) captura as mensagens em
 * http://localhost:8025 — nada sai para a internet.
 *
 * Sem SMTP_URL o mailer fica desativado: as rotas respondem normalmente, nada é
 * enviado e o log registra `mail.skipped` (sem destinatário nem conteúdo).
 */

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Identifica o tipo de mensagem nos logs (ex.: "auth.signup"). */
  template: string;
}

export interface Mailer {
  readonly enabled: boolean;
  send(message: MailMessage): Promise<void>;
}

function createSmtpMailer(url: string, from: string): Mailer {
  const transport = createTransport(
    { url, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 },
    { from },
  );
  return {
    enabled: true,
    async send(message) {
      const info = await transport.sendMail({
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      logger.info("mail.sent", { template: message.template, messageId: info.messageId });
    },
  };
}

const disabledMailer: Mailer = {
  enabled: false,
  send(message) {
    logger.warn("mail.skipped", { template: message.template, reason: "SMTP_URL não configurado" });
    return Promise.resolve();
  },
};

let mailer: Mailer | undefined;

export function getMailer(): Mailer {
  if (!mailer) {
    const env = getEnv();
    mailer = env.SMTP_URL && env.MAIL_FROM ? createSmtpMailer(env.SMTP_URL, env.MAIL_FROM) : disabledMailer;
  }
  return mailer;
}

/** Somente para testes: substitui o mailer (ex.: por um que captura as mensagens). */
export function setMailer(replacement: Mailer | undefined): void {
  mailer = replacement;
}
