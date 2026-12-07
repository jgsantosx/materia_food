import { ZodError } from "zod";

import { Prisma } from "@/generated/prisma/client";

import {
  AppError,
  ConflictError,
  ErrorCode,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
  type ErrorDetail,
} from "./app-error";

/**
 * Converte qualquer erro lançado em um AppError com resposta segura.
 * Ponto único de tradução: Zod, Prisma e erros desconhecidos.
 */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  if (error instanceof ZodError) {
    return new ValidationError("Dados inválidos.", zodIssuesToDetails(error));
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return fromPrismaKnownError(error);
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return new ServiceUnavailableError("Banco de dados indisponível.", error);
  }

  return new AppError(500, ErrorCode.INTERNAL_ERROR, "Erro interno. Tente novamente mais tarde.", {
    cause: error,
  });
}

export function zodIssuesToDetails(error: ZodError, location?: ErrorDetail["location"]): ErrorDetail[] {
  return error.issues.map((issue) => ({
    ...(location ? { location } : {}),
    path: issue.path.map(String).join("."),
    message: issue.message,
    code: issue.code,
  }));
}

/** Códigos de conexão/timeout do Prisma que indicam indisponibilidade do banco. */
const UNAVAILABLE_CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024"]);

/**
 * Com driver adapters (Prisma 7) o erro original do PostgreSQL vem em
 * meta.driverAdapterError.cause — inclusive o SQLSTATE. Atenção: `cause.detail`
 * pode conter a linha inteira (dados pessoais) e nunca é exposto nem logado.
 */
interface DriverAdapterCause {
  code?: string;
  originalCode?: string;
  kind?: string;
  constraint?: { fields?: unknown; index?: unknown };
}

function driverAdapterCause(error: Prisma.PrismaClientKnownRequestError): DriverAdapterCause | undefined {
  const adapterError = error.meta?.driverAdapterError as { cause?: DriverAdapterCause } | undefined;
  return adapterError?.cause;
}

function fromPrismaKnownError(error: Prisma.PrismaClientKnownRequestError): AppError {
  switch (error.code) {
    case "P2002":
      return new ConflictError("Já existe um registro com estes dados.", uniqueConstraintDetails(error));
    case "P2025":
      return new NotFoundError();
    case "P2003":
      return new ConflictError("A operação viola um relacionamento entre registros.");
    case "P2004":
      return integrityViolation(error);
    case "P2034":
      return new ConflictError("Conflito de concorrência. Tente novamente.");
  }

  if (UNAVAILABLE_CODES.has(error.code)) {
    return new ServiceUnavailableError("Banco de dados indisponível.", error);
  }

  // Erros repassados pelo driver adapter (ex.: P2039) — decide pelo SQLSTATE.
  const sqlState = driverAdapterCause(error)?.originalCode ?? driverAdapterCause(error)?.code;
  switch (sqlState) {
    case "23514": // check_violation
      return integrityViolation(error);
    case "23505": // unique_violation
      return new ConflictError("Já existe um registro com estes dados.", uniqueConstraintDetails(error));
    case "23503": // foreign_key_violation
      return new ConflictError("A operação viola um relacionamento entre registros.");
    case "40001": // serialization_failure
    case "40P01": // deadlock_detected
      return new ConflictError("Conflito de concorrência. Tente novamente.");
    case "57014": // query_canceled (statement_timeout)
      return new ServiceUnavailableError("A operação demorou demais. Tente novamente.", error);
  }

  return new AppError(500, ErrorCode.INTERNAL_ERROR, "Erro interno. Tente novamente mais tarde.", {
    cause: error,
  });
}

/**
 * Uma CHECK constraint barrou a gravação: a validação do service deveria ter
 * impedido antes. Responde 422 genérico; o nome da constraint vai só para o log.
 */
function integrityViolation(error: Prisma.PrismaClientKnownRequestError): AppError {
  return new AppError(422, ErrorCode.BUSINESS_RULE_VIOLATION, "Os dados violam uma regra de integridade.", {
    cause: error,
  });
}

/**
 * Campos (ou o índice) da constraint única violada. Sem adapter o Prisma informa
 * meta.target; com adapter, constraint.fields ou constraint.index.
 */
function uniqueConstraintDetails(error: Prisma.PrismaClientKnownRequestError): Record<string, unknown> {
  const target = error.meta?.target;
  if (Array.isArray(target)) return { fields: target.map(String) };

  const constraint = driverAdapterCause(error)?.constraint;
  if (Array.isArray(constraint?.fields)) return { fields: constraint.fields.map(String) };
  if (typeof constraint?.index === "string") return { constraint: constraint.index };
  return {};
}

/**
 * Identifica a constraint única violada (nome do índice com driver adapter, ou
 * os campos sem adapter). Os services usam isto para devolver conflitos de
 * domínio (ex.: SLUG_TAKEN) em vez do 409 genérico.
 */
export function getUniqueViolation(error: unknown): { constraint?: string; fields?: string[] } | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const cause = driverAdapterCause(error);
  const sqlState = cause?.originalCode ?? cause?.code;
  if (error.code !== "P2002" && sqlState !== "23505") return null;
  const details = uniqueConstraintDetails(error);
  return {
    ...(typeof details.constraint === "string" ? { constraint: details.constraint } : {}),
    ...(Array.isArray(details.fields) ? { fields: details.fields.map(String) } : {}),
  };
}
