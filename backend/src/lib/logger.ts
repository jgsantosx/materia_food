/**
 * Logger estruturado (JSON por linha) com redação automática de dados sensíveis.
 *
 * • Produção/teste: uma linha JSON por evento (coletável por Docker/Loki/etc.).
 * • Desenvolvimento: linha legível com os campos em JSON.
 * • Chaves sensíveis (senha, token, cookie, cartão, documento...) são substituídas
 *   por "[REDACTED]" em qualquer profundidade. Nunca logue corpo de requisição.
 *
 * O nível vem de LOG_LEVEL diretamente de process.env (o logger precisa funcionar
 * inclusive para reportar falha na validação das variáveis de ambiente).
 */

export type LogLevel = "debug" | "info" | "warn" | "error";
type ConfiguredLevel = LogLevel | "silent";
export type LogFields = Record<string, unknown>;

const LEVEL_WEIGHT: Record<ConfiguredLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const SENSITIVE_KEY =
  /pass(word)?|secret|token|authorization|cookie|api[-_]?key|access[-_]?key|private[-_]?key|cpf|cnpj|document|card|cvv|security[-_]?code/i;

const MAX_DEPTH = 6;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[Truncated]";
  if (value instanceof Error) return serializeError(value, depth);
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (value !== null && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      output[key] = SENSITIVE_KEY.test(key) ? "[REDACTED]" : redact(nested, depth + 1);
    }
    return output;
  }
  return value;
}

function serializeError(error: Error, depth: number): Record<string, unknown> {
  const serialized: Record<string, unknown> = {
    name: error.name,
    message: error.message,
    stack: error.stack,
  };
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" || typeof code === "number") serialized.code = code;
  if (error.cause !== undefined) serialized.cause = redact(error.cause, depth + 1);
  return serialized;
}

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

export interface LoggerOptions {
  level?: ConfiguredLevel;
  bindings?: LogFields;
  pretty?: boolean;
  /** Destino das linhas (injeção para testes). */
  write?: (line: string, level: LogLevel) => void;
}

function parseLevel(value: string | undefined): ConfiguredLevel {
  return value && value in LEVEL_WEIGHT ? (value as ConfiguredLevel) : "info";
}

const defaultWrite = (line: string, level: LogLevel) => {
  const stream = level === "error" || level === "warn" ? process.stderr : process.stdout;
  stream.write(`${line}\n`);
};

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? parseLevel(process.env.LOG_LEVEL);
  const threshold = LEVEL_WEIGHT[level];
  const bindings = options.bindings ?? {};
  const pretty = options.pretty ?? process.env.NODE_ENV === "development";
  const write = options.write ?? defaultWrite;

  const emit = (entryLevel: LogLevel, message: string, fields?: LogFields) => {
    if (LEVEL_WEIGHT[entryLevel] < threshold) return;
    const payload = redact({ ...bindings, ...fields }) as LogFields;
    const time = new Date().toISOString();
    const line = pretty
      ? `${time.slice(11, 23)} ${entryLevel.toUpperCase().padEnd(5)} ${message}${
          Object.keys(payload).length ? ` ${JSON.stringify(payload)}` : ""
        }`
      : JSON.stringify({ level: entryLevel, time, msg: message, service: "backend", ...payload });
    write(line, entryLevel);
  };

  return {
    debug: (message, fields) => emit("debug", message, fields),
    info: (message, fields) => emit("info", message, fields),
    warn: (message, fields) => emit("warn", message, fields),
    error: (message, fields) => emit("error", message, fields),
    child: (childBindings) =>
      createLogger({ level, pretty, write, bindings: { ...bindings, ...childBindings } }),
  };
}

export const logger: Logger = createLogger();
