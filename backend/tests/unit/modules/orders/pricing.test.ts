import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { LINE_ISSUES, priceLine, productsWithoutStock, sumMoney, type PricingProduct } from "@/modules/orders/pricing";

const d = (value: string) => new Prisma.Decimal(value);

function burger(overrides: Partial<PricingProduct> = {}): PricingProduct {
  return {
    id: "burger",
    name: "X-Burger",
    sku: null,
    categoryId: "00000000-0000-7000-8000-0000000000c1",
    categoryName: "Lanches",
    categoryActive: true,
    price: d("30.00"),
    promotionalPrice: d("28.00"),
    isAvailable: true,
    trackStock: false,
    stockQuantity: null,
    groups: [
      {
        id: "ponto",
        name: "Ponto da carne",
        minSelections: 1,
        maxSelections: 1,
        options: [
          { id: "ao-ponto", name: "Ao ponto", additionalPrice: d("0.00"), maxQuantity: 1, isAvailable: true },
          { id: "bem-passado", name: "Bem passado", additionalPrice: d("0.00"), maxQuantity: 1, isAvailable: true },
        ],
      },
      {
        id: "adicionais",
        name: "Adicionais",
        minSelections: 0,
        maxSelections: 3,
        options: [
          { id: "bacon", name: "Bacon", additionalPrice: d("4.50"), maxQuantity: 2, isAvailable: true },
          { id: "cheddar", name: "Cheddar", additionalPrice: d("3.10"), maxQuantity: 1, isAvailable: true },
          { id: "ovo", name: "Ovo", additionalPrice: d("2.00"), maxQuantity: 1, isAvailable: false },
        ],
      },
    ],
    ...overrides,
  };
}

const codes = (result: ReturnType<typeof priceLine>) => result.issues.map((issue) => issue.code);

describe("cálculo do item (servidor)", () => {
  it("preço promocional + adicionais × quantidade, em Decimal exato", () => {
    const { line, issues } = priceLine(burger(), [{ optionId: "cheddar", quantity: 1 }, { optionId: "ao-ponto", quantity: 1 }, { optionId: "bacon", quantity: 2 }], 3);
    expect(issues).toEqual([]);
    expect(line?.unitPrice.toFixed(2)).toBe("28.00");
    expect(line?.optionsTotal.toFixed(2)).toBe("12.10"); // 2 × 4,50 + 3,10
    expect(line?.unitTotal.toFixed(2)).toBe("40.10");
    expect(line?.totalPrice.toFixed(2)).toBe("120.30");
    // Ordem do cardápio, não a do pedido.
    expect(line?.options.map((option) => option.optionId)).toEqual(["ao-ponto", "bacon", "cheddar"]);
  });

  it("sem promoção usa o preço cheio; adicional sem custo não altera o valor", () => {
    const { line } = priceLine(burger({ promotionalPrice: null }), [{ optionId: "bem-passado", quantity: 1 }], 1);
    expect(line?.totalPrice.toFixed(2)).toBe("30.00");
  });

  it("aponta cada problema de uma vez: obrigatório faltando, esgotado, quantidade e máximo do grupo", () => {
    const result = priceLine(
      burger(),
      [
        { optionId: "bacon", quantity: 3 },
        { optionId: "ovo", quantity: 1 },
      ],
      1,
    );
    expect(result.line).toBeNull();
    expect(codes(result).sort()).toEqual(
      [LINE_ISSUES.OPTION_QUANTITY_EXCEEDED, LINE_ISSUES.OPTION_UNAVAILABLE, LINE_ISSUES.GROUP_MAX_EXCEEDED, LINE_ISSUES.GROUP_MIN_NOT_MET].sort(),
    );
  });

  it("recusa adicional de outro produto e adicional repetido", () => {
    expect(codes(priceLine(burger(), [{ optionId: "ao-ponto", quantity: 1 }, { optionId: "de-outro-produto", quantity: 1 }], 1))).toEqual([LINE_ISSUES.OPTION_NOT_ALLOWED]);
    expect(codes(priceLine(burger(), [{ optionId: "ao-ponto", quantity: 1 }, { optionId: "ao-ponto", quantity: 1 }], 1))).toEqual([LINE_ISSUES.OPTION_DUPLICATED]);
  });

  it("produto removido, desativado, de categoria inativa ou com grupo obrigatório impossível → indisponível", () => {
    const pick = [{ optionId: "ao-ponto", quantity: 1 }];
    expect(codes(priceLine(null, pick, 1))).toEqual([LINE_ISSUES.PRODUCT_UNAVAILABLE]);
    expect(codes(priceLine(burger({ isAvailable: false }), pick, 1))).toEqual([LINE_ISSUES.PRODUCT_UNAVAILABLE]);
    expect(codes(priceLine(burger({ categoryActive: false }), pick, 1))).toEqual([LINE_ISSUES.PRODUCT_UNAVAILABLE]);
    const product = burger();
    for (const option of product.groups[0]?.options ?? []) option.isAvailable = false;
    expect(codes(priceLine(product, [], 1))).toContain(LINE_ISSUES.PRODUCT_UNAVAILABLE);
  });

  it("estoque soma todas as linhas do mesmo produto", () => {
    const products = new Map([
      ["refri", { trackStock: true, stockQuantity: 3 }],
      ["burger", { trackStock: false, stockQuantity: null }],
    ]);
    expect(productsWithoutStock(products, [{ productId: "refri", quantity: 2 }, { productId: "refri", quantity: 1 }])).toEqual(new Set());
    expect(productsWithoutStock(products, [{ productId: "refri", quantity: 2 }, { productId: "refri", quantity: 2 }, { productId: "burger", quantity: 99 }])).toEqual(new Set(["refri"]));
  });

  it("soma de dinheiro sem erro de ponto flutuante", () => {
    expect(sumMoney([d("0.10"), d("0.20"), d("0.30")]).toFixed(2)).toBe("0.60");
    expect(sumMoney([]).toFixed(2)).toBe("0.00");
  });
});
