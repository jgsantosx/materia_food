import { z } from "@/shared/validators/zod";

/**
 * Tema da loja virtual (store_settings.theme) — docs/ARCHITECTURE.md §16.
 *
 * O lojista escolhe só o que muda a identidade sem quebrar a leitura:
 * cor principal, cor de fundo e o arredondamento dos cartões. O servidor:
 *  • aceita cores apenas como #RRGGBB (nada de CSS livre: impede injeção de
 *    estilo na página pública, que recebe os valores em variáveis CSS);
 *  • escolhe a cor do texto sobre a cor principal (grafite ou branco, o de
 *    maior contraste — sempre ≥ 4,5:1, WCAG AA);
 *  • recusa fundos escuros: o texto da loja é grafite e precisa de 4,5:1;
 *  • calcula a cor de "hover" (10% mais escura).
 * O tema vale SÓ dentro de [data-scope="storefront"]; painéis não mudam.
 */

export const CORNER_STYLES = { rounded: "1.25rem", soft: "0.75rem", square: "0.25rem" } as const;
export type CornerStyle = keyof typeof CORNER_STYLES;

const FOREGROUND_DARK = "#171717";
const FOREGROUND_LIGHT = "#FFFFFF";
export const MIN_TEXT_CONTRAST = 4.5;

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "use uma cor no formato #RRGGBB")
  .transform((value) => value.toUpperCase());

export const storeThemeInputSchema = z
  .object({
    primaryColor: hexColorSchema.nullable(),
    backgroundColor: hexColorSchema.nullable(),
    cornerStyle: z.enum(["rounded", "soft", "square"]),
  })
  .superRefine((theme, ctx) => {
    if (theme.backgroundColor) {
      const ratio = contrastRatio(theme.backgroundColor, FOREGROUND_DARK);
      if (ratio < MIN_TEXT_CONTRAST) {
        ctx.addIssue({
          code: "custom",
          path: ["backgroundColor"],
          message: `fundo escuro demais: o texto ficaria com contraste ${ratio.toFixed(1).replace(".", ",")}:1 (mínimo 4,5:1). Escolha um tom mais claro.`,
        });
      }
    }
  });
export type StoreThemeInput = z.output<typeof storeThemeInputSchema>;

export interface StoreTheme {
  primaryColor: string | null;
  backgroundColor: string | null;
  cornerStyle: CornerStyle;
}

/** Variáveis aplicadas pela loja virtual; null = usar o padrão institucional. */
export interface ResolvedStoreTheme extends StoreTheme {
  primaryHoverColor: string | null;
  primaryForegroundColor: string | null;
  radius: string;
}

export const DEFAULT_THEME: StoreTheme = { primaryColor: null, backgroundColor: null, cornerStyle: "rounded" };

/**
 * Lê o JSON gravado com tolerância: valores fora do formato (gravados à mão,
 * versão antiga) viram o padrão em vez de chegar ao CSS da loja.
 */
export function parseStoredTheme(value: unknown): StoreTheme {
  const parsed = storeThemeInputSchema.safeParse({ ...DEFAULT_THEME, ...(value && typeof value === "object" ? value : {}) });
  return parsed.success ? parsed.data : DEFAULT_THEME;
}

export function resolveTheme(theme: StoreTheme): ResolvedStoreTheme {
  const primary = theme.primaryColor;
  return {
    ...theme,
    primaryHoverColor: primary ? darken(primary, 0.1) : null,
    primaryForegroundColor: primary ? readableForeground(primary) : null,
    radius: CORNER_STYLES[theme.cornerStyle],
  };
}

// --- cor ---------------------------------------------------------------------

function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Luminância relativa (WCAG 2.x). */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Grafite ou branco — o de maior contraste com a cor informada. Em tons médios
 * (ex.: #777777) nenhum dos dois chega a 4,5:1; aí vale o preto puro, que
 * garante ≥ 4,5:1 sempre que o branco não garante.
 */
export function readableForeground(background: string): string {
  const best = contrastRatio(background, FOREGROUND_DARK) >= contrastRatio(background, FOREGROUND_LIGHT) ? FOREGROUND_DARK : FOREGROUND_LIGHT;
  return contrastRatio(background, best) >= MIN_TEXT_CONTRAST ? best : "#000000";
}

export function darken(hex: string, amount: number): string {
  return `#${channels(hex)
    .map((channel) => Math.round(channel * (1 - amount)).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}
