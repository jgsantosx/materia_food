import type { UserTokenPurpose } from "@/generated/prisma/enums";
import type { RateLimitRule } from "@/shared/security/rate-limit";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Sessão expira após 7 dias sem uso (renovação deslizante) e, no máximo, 30 dias após o login. */
export const SESSION_IDLE_TTL_MS = 7 * DAY;
export const SESSION_ABSOLUTE_TTL_MS = 30 * DAY;
/** Grava last_used_at no máximo a cada 15 min por sessão (evita escrita a cada requisição). */
export const SESSION_TOUCH_INTERVAL_MS = 15 * MINUTE;
/** Sessões ativas por usuário; ao exceder, as menos usadas são revogadas. */
export const MAX_ACTIVE_SESSIONS_PER_USER = 20;

export const USER_TOKEN_TTL_MS: Record<UserTokenPurpose, number> = {
  SIGNUP: 24 * HOUR,
  INVITATION: 7 * DAY,
  PASSWORD_RESET: 1 * HOUR,
};

export const AUTH_RATE_LIMITS = {
  /** Todas as tentativas de login por IP. */
  loginByIp: { name: "login:ip", limit: 30, windowSeconds: 15 * 60 },
  /** Tentativas por conta; zera após login bem-sucedido. */
  loginByEmail: { name: "login:email", limit: 10, windowSeconds: 15 * 60 },
  signupByIp: { name: "signup:ip", limit: 10, windowSeconds: 60 * 60 },
  forgotByIp: { name: "forgot:ip", limit: 10, windowSeconds: 60 * 60 },
  /** E-mails transacionais por endereço (cadastro + recuperação): evita "bombardeio". */
  mailByAddress: { name: "mail:address", limit: 3, windowSeconds: 60 * 60 },
  /** Uso/inspeção de links recebidos por e-mail. */
  tokenByIp: { name: "token:ip", limit: 30, windowSeconds: 15 * 60 },
  passwordChangeByUser: { name: "password-change:user", limit: 10, windowSeconds: 15 * 60 },
} as const satisfies Record<string, RateLimitRule>;
