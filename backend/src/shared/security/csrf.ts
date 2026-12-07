/**
 * Proteção CSRF para métodos que alteram estado (docs/ARCHITECTURE.md §14).
 *
 * Camadas: cookie de sessão SameSite=Lax; corpo sempre application/json (um
 * formulário HTML não consegue enviá-lo, e fetch cross-origin com esse tipo
 * exige preflight CORS, negado a origens desconhecidas); e esta verificação de
 * origem, que cobre também requisições sem corpo (ex.: logout).
 *
 * Regras (na ordem):
 *  1. GET/HEAD/OPTIONS: sempre permitidos (não alteram estado).
 *  2. Sec-Fetch-Site same-origin/none: requisição da própria origem → permitida.
 *     (Cobre domínios personalizados das lojas sem listá-los.)
 *  3. Origin presente: permitido se estiver na lista de origens confiáveis ou se
 *     o host for o mesmo da requisição (navegadores sem Sec-Fetch-Site).
 *  4. Sec-Fetch-Site same-site/cross-site sem origem confiável: bloqueado.
 *  5. Sem Origin e sem Sec-Fetch-Site: cliente não-navegador (curl, integração
 *     servidor-servidor). Não carrega cookies de vítima → permitido.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface CsrfInput {
  method: string;
  headers: Headers;
}

export function isCsrfSafe({ method, headers }: CsrfInput, trustedOrigins: ReadonlySet<string>): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;

  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite === "same-origin" || fetchSite === "none") return true;

  const origin = headers.get("origin");
  if (origin && origin !== "null") {
    if (trustedOrigins.has(origin)) return true;
    if (fetchSite === null) return hostOf(origin) === requestHost(headers);
    return false;
  }

  if (origin === "null") return false;
  return fetchSite === null;
}

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    return null;
  }
}

function requestHost(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return (forwarded || headers.get("host"))?.toLowerCase() ?? null;
}
