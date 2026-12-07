import { getMailer, type MailMessage } from "@/lib/mailer";
import { runInBackground } from "@/shared/jobs/background";

/** Envia fora do caminho da resposta: o tempo de resposta não revela se o e-mail existe. */
export function deliverMail(to: string, message: Omit<MailMessage, "to">): void {
  runInBackground(`mail:${message.template}`, () => getMailer().send({ ...message, to }));
}
