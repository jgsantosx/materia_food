/**
 * Valores da paleta institucional para contextos que não leem CSS
 * (metadata/theme-color, e-mails, imagens Open Graph, documentação de tokens).
 * Fonte de verdade visual: src/styles/tokens.css — mantenha os valores em sincronia.
 */
export const brandPalette = [
  {
    token: "--fc-brand-graphite",
    name: "Grafite",
    hex: "#171717",
    usage: "Texto principal, superfícies escuras",
  },
  {
    token: "--fc-brand-amber",
    name: "Âmbar",
    hex: "#F59E0B",
    usage: "Ação primária (com texto grafite)",
  },
  {
    token: "--fc-brand-cream",
    name: "Creme",
    hex: "#FFF8EE",
    usage: "Fundo de página",
  },
  {
    token: "--fc-brand-green",
    name: "Verde",
    hex: "#16A34A",
    usage: "Sucesso, loja aberta",
  },
] as const;

export const BRAND_THEME_COLOR = "#171717";
