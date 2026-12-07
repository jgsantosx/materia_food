import type { CSSProperties } from "react";

import type { CornerStyle, StoreTheme } from "@/lib/api/types";

/**
 * Tema da loja → variáveis CSS do escopo [data-scope="storefront"] (tokens.css).
 * O backend já valida as cores (#RRGGBB, contraste mínimo); aqui conferimos de
 * novo o formato antes de colocar no atributo style — nunca CSS livre.
 */

const HEX = /^#[0-9A-F]{6}$/i;

const CONTROL_RADIUS: Record<CornerStyle, string> = { rounded: "9999px", soft: "0.75rem", square: "0.25rem" };
const CARD_RADIUS: Record<CornerStyle, string> = { rounded: "1.25rem", soft: "0.75rem", square: "0.25rem" };

const color = (value: string | null | undefined) => (value && HEX.test(value) ? value : undefined);

export function storeThemeStyle(theme: Pick<StoreTheme, "primaryColor" | "primaryHoverColor" | "primaryForegroundColor" | "backgroundColor" | "cornerStyle"> | null | undefined): CSSProperties {
  if (!theme) return {};
  const corner = theme.cornerStyle in CARD_RADIUS ? theme.cornerStyle : "rounded";
  const vars: Record<string, string | undefined> = {
    "--store-primary": color(theme.primaryColor),
    "--store-primary-hover": color(theme.primaryColor) ? color(theme.primaryHoverColor) : undefined,
    "--store-primary-foreground": color(theme.primaryColor) ? color(theme.primaryForegroundColor) : undefined,
    "--store-background": color(theme.backgroundColor),
    "--store-radius": CARD_RADIUS[corner],
    "--store-radius-control": CONTROL_RADIUS[corner],
  };
  return Object.fromEntries(Object.entries(vars).filter(([, value]) => value !== undefined)) as CSSProperties;
}

// --- Prévia no editor de tema (o valor salvo é o que o backend calcular) -----

const GRAPHITE = "#171717";
const WHITE = "#FFFFFF";
export const MIN_TEXT_CONTRAST = 4.5;

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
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

export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

/** Mesmo cálculo do backend: grafite ou branco; preto puro em tons médios. */
export function previewTheme(primaryColor: string | null, backgroundColor: string | null, cornerStyle: CornerStyle) {
  const primary = primaryColor && HEX.test(primaryColor) ? primaryColor.toUpperCase() : null;
  let foreground: string | null = null;
  let hover: string | null = null;
  if (primary) {
    const best = contrastRatio(primary, GRAPHITE) >= contrastRatio(primary, WHITE) ? GRAPHITE : WHITE;
    foreground = contrastRatio(primary, best) >= MIN_TEXT_CONTRAST ? best : "#000000";
    hover = `#${channels(primary)
      .map((channel) => Math.round(channel * 0.9).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()}`;
  }
  const background = backgroundColor && HEX.test(backgroundColor) ? backgroundColor.toUpperCase() : null;
  return {
    primaryColor: primary,
    primaryHoverColor: hover,
    primaryForegroundColor: foreground,
    backgroundColor: background,
    cornerStyle,
    backgroundTooDark: background !== null && contrastRatio(background, GRAPHITE) < MIN_TEXT_CONTRAST,
  };
}
