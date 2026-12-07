import { describe, expect, it } from "vitest";

import { hasStock, isGroupSatisfiable, isProductOrderable, selectableUnits } from "@/modules/catalog/availability";

const product = { isAvailable: true, trackStock: false, stockQuantity: null };
const option = (isAvailable: boolean, maxQuantity = 1) => ({ isAvailable, maxQuantity });

describe("disponibilidade do catálogo", () => {
  it("conta só as opções disponíveis, respeitando a quantidade máxima de cada uma", () => {
    expect(selectableUnits([option(true, 2), option(false, 5), option(true)])).toBe(3);
    expect(selectableUnits([])).toBe(0);
  });

  it("grupo obrigatório precisa de opções disponíveis suficientes; opcional e inativo nunca bloqueiam", () => {
    expect(isGroupSatisfiable({ isActive: true, minSelections: 0, options: [] })).toBe(true);
    expect(isGroupSatisfiable({ isActive: true, minSelections: 1, options: [option(false)] })).toBe(false);
    expect(isGroupSatisfiable({ isActive: true, minSelections: 2, options: [option(true, 2)] })).toBe(true);
    expect(isGroupSatisfiable({ isActive: true, minSelections: 3, options: [option(true, 2)] })).toBe(false);
    expect(isGroupSatisfiable({ isActive: false, minSelections: 3, options: [] })).toBe(true);
  });

  it("estoque só conta quando controlado", () => {
    expect(hasStock(product)).toBe(true);
    expect(hasStock({ ...product, trackStock: true, stockQuantity: 0 })).toBe(false);
    expect(hasStock({ ...product, trackStock: true, stockQuantity: 1 })).toBe(true);
  });

  it("produto pedível = disponível + com estoque + todos os grupos atendíveis", () => {
    const required = { isActive: true, minSelections: 1, options: [option(true)] };
    expect(isProductOrderable(product, [required])).toBe(true);
    expect(isProductOrderable({ ...product, isAvailable: false }, [])).toBe(false);
    expect(isProductOrderable({ ...product, trackStock: true, stockQuantity: 0 }, [])).toBe(false);
    expect(isProductOrderable(product, [required, { ...required, options: [option(false)] }])).toBe(false);
  });
});
