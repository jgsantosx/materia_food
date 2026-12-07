import { z } from "@/shared/validators/zod";

export const dependencyCheckSchema = z.object({
  status: z.enum(["up", "down", "disabled"]),
  latencyMs: z.number().optional(),
});

export const livenessSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  uptimeSeconds: z.number().int(),
  timestamp: z.iso.datetime(),
});

export const readinessSchema = z.object({
  status: z.enum(["ok", "degraded", "unavailable"]),
  checks: z.object({
    database: dependencyCheckSchema,
    redis: dependencyCheckSchema,
  }),
  timestamp: z.iso.datetime(),
});

export type DependencyCheck = z.output<typeof dependencyCheckSchema>;
export type LivenessReport = z.output<typeof livenessSchema>;
export type ReadinessReport = z.output<typeof readinessSchema>;
