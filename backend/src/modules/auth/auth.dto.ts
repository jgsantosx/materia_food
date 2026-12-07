/** Saída pública de um usuário (whitelist: nunca expõe password_hash ou status interno). */
export function userDto(user: {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

export type UserDto = ReturnType<typeof userDto>;

export const userDtoSelect = {
  id: true,
  email: true,
  name: true,
  phone: true,
  emailVerifiedAt: true,
  createdAt: true,
} as const;
