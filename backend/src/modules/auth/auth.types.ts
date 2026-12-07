/** Usuário autenticado da requisição (resolvido a partir do cookie de sessão). */
export interface AuthContext {
  readonly sessionId: string;
  readonly userId: string;
  readonly email: string;
  readonly name: string;
}
