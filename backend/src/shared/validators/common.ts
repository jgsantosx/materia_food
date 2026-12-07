import { z } from "./zod";

/**
 * Schemas Zod reutilizáveis. Cada um normaliza a entrada (trim, minúsculas,
 * remoção de máscara) antes de validar, para que o service sempre receba o
 * valor canônico que vai para o banco.
 */

export const uuidSchema = z.uuid({ error: "identificador inválido" });

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ error: "e-mail inválido" }))
  .meta({ example: "maria@exemplo.com.br" });

/**
 * Política de senha (OWASP ASVS 5 / NIST 800-63B): comprimento mínimo, sem
 * regras de composição. Máximo de 128 limita o custo do Argon2 por requisição.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `a senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres`)
  .max(PASSWORD_MAX_LENGTH, `a senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres`)
  .refine((value) => value.trim().length >= PASSWORD_MIN_LENGTH, "a senha não pode ser composta só de espaços")
  .meta({ format: "password" });

export const personNameSchema = z.string().trim().min(2).max(160).meta({ example: "Maria Souza" });

/** Telefone internacional E.164 (ex.: +5521999998888). */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, "use o formato internacional, ex.: +5521999998888")
  .meta({ example: "+5521999998888" });

// -----------------------------------------------------------------------------
// Slug da loja: vira subdomínio (<slug>.dominio-da-plataforma), por isso segue as
// regras de rótulo DNS (mesma regex da CHECK constraint stores_slug_check).
// -----------------------------------------------------------------------------

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Subdomínios usados pela própria plataforma ou que confundiriam o cliente. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "admin", "ajuda", "api", "app", "assets", "billing", "blog", "cadastro", "cdn", "conta",
  "dashboard", "dev", "docs", "email", "entrar", "ftp", "help", "login", "mail", "ns1", "ns2",
  "painel", "plataforma", "platform", "root", "smtp", "staging", "static", "status", "suporte",
  "support", "teste", "test", "www",
]);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "o endereço deve ter pelo menos 3 caracteres")
  .max(63)
  .regex(SLUG_PATTERN, "use apenas letras minúsculas, números e hífen (sem hífen no início ou no fim)")
  .refine((slug) => !RESERVED_SLUGS.has(slug), "este endereço é reservado pela plataforma")
  .meta({ example: "hamburgueria-do-ze" });

// -----------------------------------------------------------------------------
// Documentos brasileiros
// -----------------------------------------------------------------------------

export function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  for (const length of [9, 10]) {
    let sum = 0;
    for (let index = 0; index < length; index += 1) sum += Number(digits[index]) * (length + 1 - index);
    const check = ((sum * 10) % 11) % 10;
    if (check !== Number(digits[length])) return false;
  }
  return true;
}

export function isValidCnpj(digits: string): boolean {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;
  const weights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  for (const length of [12, 13]) {
    let sum = 0;
    const offset = weights.length - length;
    for (let index = 0; index < length; index += 1) sum += Number(digits[index]) * (weights[offset + index] ?? 0);
    const remainder = sum % 11;
    const check = remainder < 2 ? 0 : 11 - remainder;
    if (check !== Number(digits[length])) return false;
  }
  return true;
}

/** CPF ou CNPJ, com ou sem máscara. Saída: somente dígitos. */
export const brDocumentSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[.\-/\s]/g, ""))
  .refine((digits) => isValidCpf(digits) || isValidCnpj(digits), "CPF ou CNPJ inválido")
  .meta({ example: "11.222.333/0001-81" });

export const BRAZILIAN_STATES = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB",
  "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
] as const;

export const stateSchema = z.string().trim().toUpperCase().pipe(z.enum(BRAZILIAN_STATES));

/** CEP com ou sem máscara. Saída: 8 dígitos. */
export const postalCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[.\-\s]/g, ""))
  .refine((digits) => /^\d{8}$/.test(digits), "CEP inválido")
  .meta({ example: "20040-002" });

// -----------------------------------------------------------------------------
// Diversos
// -----------------------------------------------------------------------------

let timeZones: ReadonlySet<string> | undefined;
function supportedTimeZones(): ReadonlySet<string> {
  timeZones ??= new Set(Intl.supportedValuesOf("timeZone"));
  return timeZones;
}

export const timezoneSchema = z
  .string()
  .trim()
  .refine((value) => supportedTimeZones().has(value), "fuso horário IANA inválido")
  .meta({ example: "America/Sao_Paulo" });

/** Domínio personalizado (FQDN, minúsculas, sem esquema, porta ou caminho). */
export const hostnameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    "informe apenas o domínio, ex.: pedidos.minhaloja.com.br",
  )
  .meta({ example: "pedidos.minhaloja.com.br" });

/** Coordenada decimal (até 6 casas) como string, para virar Prisma.Decimal sem float. */
export function coordinateSchema(max: 90 | 180) {
  return z
    .string()
    .trim()
    .regex(/^-?\d{1,3}(?:\.\d{1,6})?$/, "use até 6 casas decimais, ex.: -22.906847")
    .refine((value) => Math.abs(Number(value)) <= max, `deve estar entre -${max} e ${max}`);
}

/**
 * Valor monetário como STRING decimal ("29.90"), nunca número: JSON numérico
 * vira float no parse. Até 10 dígitos inteiros e 2 casas. Saída normalizada
 * com 2 casas, pronta para Prisma.Decimal.
 */
export const moneySchema = z
  .string()
  .trim()
  .regex(/^\d{1,10}(?:[.,]\d{1,2})?$/, 'use o formato "29.90" (até 2 casas decimais)')
  .transform((value) => {
    const [integer = "0", fraction = ""] = value.replace(",", ".").split(".");
    return `${BigInt(integer).toString()}.${fraction.padEnd(2, "0")}`;
  })
  .meta({ type: "string", example: "29.90", description: "Valor em reais como string decimal" });

/** Compara dois valores já normalizados por moneySchema (sem float). */
export function compareMoney(a: string, b: string): number {
  const toCents = (value: string) => BigInt(value.replace(".", ""));
  const diff = toCents(a) - toCents(b);
  return diff === 0n ? 0 : diff > 0n ? 1 : -1;
}

/** Texto livre opcional: string vazia vira null (limpa o campo). */
export function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable();
}

/**
 * Telefone digitado no checkout, em qualquer formato comum no Brasil —
 * "(21) 99999-8888", "21999998888", "+55 21 99999-8888" — normalizado para
 * E.164 (+5521999998888). Números internacionais com "+" também são aceitos.
 */
export const customerPhoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((value, context) => {
    const international = value.startsWith("+");
    const digits = value.replace(/\D/g, "");
    let e164: string | null = null;
    if (international && /^[1-9]\d{7,14}$/.test(digits)) e164 = `+${digits}`;
    else if (!international && /^[1-9]{2}9?\d{8}$/.test(digits)) e164 = `+55${digits}`;
    else if (!international && /^55[1-9]{2}9?\d{8}$/.test(digits)) e164 = `+${digits}`;
    if (!e164 || (e164.startsWith("+55") && !/^\+55[1-9]{2}(?:9\d{8}|[2-5]\d{7})$/.test(e164))) {
      context.addIssue({ code: "custom", message: "informe um telefone com DDD, ex.: (21) 99999-8888" });
      return z.NEVER;
    }
    return e164;
  })
  .meta({ type: "string", example: "(21) 99999-8888", description: "Telefone com DDD; normalizado para E.164" });
