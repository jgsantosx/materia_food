import {
  emailSchema,
  PASSWORD_MAX_LENGTH,
  passwordSchema,
  personNameSchema,
  uuidSchema,
} from "@/shared/validators/common";
import { z } from "@/shared/validators/zod";

// ----------------------------------------------------------------------------- entrada

export const signupBodySchema = z.object({ name: personNameSchema, email: emailSchema });
export type SignupInput = z.output<typeof signupBodySchema>;

/** No login a política de senha não é aplicada (senhas antigas continuam válidas). */
export const loginBodySchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH).meta({ format: "password" }),
});
export type LoginInput = z.output<typeof loginBodySchema>;

export const forgotPasswordBodySchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.output<typeof forgotPasswordBodySchema>;

const emailTokenSchema = z.string().trim().min(1).max(128).meta({ description: "Token recebido no link do e-mail" });

export const inspectTokenBodySchema = z.object({ token: emailTokenSchema });

export const setPasswordBodySchema = z.object({ token: emailTokenSchema, password: passwordSchema });
export type SetPasswordInput = z.output<typeof setPasswordBodySchema>;

export const changePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH).meta({ format: "password" }),
    newPassword: passwordSchema,
  })
  .refine((input) => input.currentPassword !== input.newPassword, {
    path: ["newPassword"],
    message: "a nova senha deve ser diferente da atual",
  });
export type ChangePasswordInput = z.output<typeof changePasswordBodySchema>;

export const sessionParamsSchema = z.object({ sessionId: uuidSchema });

// ----------------------------------------------------------------------------- saída

export const userSchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    name: z.string(),
    phone: z.string().nullable(),
    emailVerifiedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "User" });

export const authResultSchema = z.object({ user: userSchema });

export const acceptedSchema = z.object({ message: z.string() }).meta({ id: "Accepted" });

export const tokenInfoSchema = z.object({
  purpose: z.enum(["SIGNUP", "INVITATION", "PASSWORD_RESET"]),
  email: z.string(),
  name: z.string(),
  expiresAt: z.iso.datetime(),
});

export const sessionSchema = z
  .object({
    id: z.uuid(),
    current: z.boolean(),
    ipAddress: z.string().nullable(),
    userAgent: z.string().nullable(),
    createdAt: z.iso.datetime(),
    lastUsedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: "Session" });

export const revokedSessionsSchema = z.object({ revoked: z.number().int() });
