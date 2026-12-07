import { paginationQuerySchema } from "@/shared/http/pagination";
import { uuidSchema } from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

export const auditListQuerySchema = paginationQuerySchema.extend({
  action: z.string().trim().max(100).optional().meta({ example: "membership.created" }),
  entityType: z.enum(["user", "session", "tenant", "store", "membership"]).optional(),
  entityId: uuidSchema.optional(),
});

export type AuditListQuery = z.output<typeof auditListQuerySchema>;

export const auditLogSchema = z
  .object({
    id: z.uuid(),
    tenantId: z.uuid().nullable(),
    action: z.string(),
    entityType: z.string(),
    entityId: z.uuid().nullable(),
    metadata: z.record(z.string(), z.unknown()).nullable(),
    ipAddress: z.string().nullable(),
    actor: z.object({ id: z.uuid(), name: z.string(), email: z.string() }).nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "AuditLog" });
