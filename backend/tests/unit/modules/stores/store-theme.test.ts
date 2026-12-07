import { describe, expect, it } from "vitest";

import { contrastRatio, DEFAULT_THEME, parseStoredTheme, readableForeground, resolveTheme, storeThemeInputSchema } from "@/modules/stores/store-theme";

describe("tema da loja", () => {
  it("contraste WCAG: preto × branco = 21:1", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
  });

  it("texto sobre a cor principal: grafite em cores claras, branco em escuras — sempre ≥ 4,5:1", () => {
    expect(readableForeground("#F59E0B")).toBe("#171717");
    expect(readableForeground("#1D4ED8")).toBe("#FFFFFF");
    for (const color of ["#E11D48", "#16A34A", "#7C3AED", "#777777", "#0EA5E9", "#FACC15", "#808080", "#6B7280"]) {
      expect(contrastRatio(color, readableForeground(color))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("deriva hover e raio; normaliza a cor para maiúsculas", () => {
    const theme = resolveTheme(storeThemeInputSchema.parse({ primaryColor: "#e11d48", backgroundColor: null, cornerStyle: "soft" }));
    expect(theme).toMatchObject({ primaryColor: "#E11D48", primaryHoverColor: "#CB1A41", primaryForegroundColor: "#FFFFFF", radius: "0.75rem" });
  });

  it("recusa fundo escuro (texto ilegível) e qualquer valor que não seja #RRGGBB (sem CSS livre)", () => {
    const dark = storeThemeInputSchema.safeParse({ primaryColor: null, backgroundColor: "#333333", cornerStyle: "rounded" });
    expect(dark.success).toBe(false);
    expect(dark.error?.issues[0]?.message).toContain("fundo escuro demais");
    for (const value of ["red", "#FFF", "#12345G", "#123456; background:url(x)", "var(--x)"]) {
      expect(storeThemeInputSchema.safeParse({ primaryColor: value, backgroundColor: null, cornerStyle: "rounded" }).success).toBe(false);
    }
  });

  it("JSON gravado inválido ou antigo vira o padrão em vez de chegar ao CSS", () => {
    expect(parseStoredTheme({})).toEqual(DEFAULT_THEME);
    expect(parseStoredTheme(null)).toEqual(DEFAULT_THEME);
    expect(parseStoredTheme({ primaryColor: "</style><script>" })).toEqual(DEFAULT_THEME);
    expect(parseStoredTheme({ primaryColor: "#123456" })).toEqual({ ...DEFAULT_THEME, primaryColor: "#123456" });
  });
});

describe("tema da loja — varredura de contraste", () => {
  it("a cor de texto escolhida passa 4,5:1 para qualquer cor principal", () => {
    for (let r = 0; r < 256; r += 15) {
      for (let g = 0; g < 256; g += 15) {
        for (let b = 0; b < 256; b += 15) {
          const color = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
          expect(contrastRatio(color, readableForeground(color))).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
