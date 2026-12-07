import { z } from "@/shared/validators/zod";

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;

/** Query de paginação por página: ?page=1&pageSize=20 */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

export type PaginationQuery = z.output<typeof paginationQuerySchema>;

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function toSkipTake({ page, pageSize }: PaginationQuery): { skip: number; take: number } {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

export function buildPageMeta(total: number, { page, pageSize }: PaginationQuery): PageMeta {
  return { page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}

export type SortDirection = "asc" | "desc";
export interface SortField<F extends string> {
  field: F;
  direction: SortDirection;
}

/**
 * Ordenação por whitelist: ?sort=-createdAt,name
 * ("-" = descendente). Campos fora da lista são rejeitados com 400.
 */
export function sortQuerySchema<const F extends string>(allowed: readonly [F, ...F[]], fallback: string) {
  const allowedSet = new Set<string>(allowed);
  return z
    .string()
    .trim()
    .max(200)
    .default(fallback)
    .transform((value, ctx): SortField<F>[] => {
      const fields: SortField<F>[] = [];
      for (const token of value.split(",").map((part) => part.trim()).filter(Boolean)) {
        const direction: SortDirection = token.startsWith("-") ? "desc" : "asc";
        const field = token.replace(/^[-+]/, "");
        if (!allowedSet.has(field)) {
          ctx.addIssue({ code: "custom", message: `ordenação não suportada: "${field}". Use: ${allowed.join(", ")}` });
          return z.NEVER;
        }
        if (!fields.some((existing) => existing.field === field)) {
          fields.push({ field: field as F, direction });
        }
      }
      return fields;
    });
}

/** Converte a ordenação validada para o formato `orderBy` do Prisma. */
export function toOrderBy<F extends string>(fields: SortField<F>[]): Array<Record<F, SortDirection>> {
  return fields.map(({ field, direction }) => ({ [field]: direction }) as Record<F, SortDirection>);
}
