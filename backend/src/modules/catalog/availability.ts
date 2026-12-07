/**
 * Regras de disponibilidade do catálogo — funções puras, usadas no painel, no
 * cardápio público e (Fase 4) na validação do carrinho/pedido no servidor.
 */

export interface OptionState {
  isAvailable: boolean;
  maxQuantity: number;
}

export interface GroupState {
  isActive: boolean;
  minSelections: number;
  options: readonly OptionState[];
}

export interface ProductState {
  isAvailable: boolean;
  trackStock: boolean;
  stockQuantity: number | null;
}

/** Quantas escolhas o cliente consegue fazer no grupo com as opções disponíveis agora. */
export function selectableUnits(options: readonly OptionState[]): number {
  return options.reduce((total, option) => total + (option.isAvailable ? option.maxQuantity : 0), 0);
}

/**
 * Um grupo é atendível quando as opções disponíveis alcançam o mínimo exigido.
 * Grupo desativado não é oferecido, logo não bloqueia o produto.
 */
export function isGroupSatisfiable(group: GroupState): boolean {
  if (!group.isActive) return true;
  return selectableUnits(group.options) >= group.minSelections;
}

export function hasStock(product: ProductState): boolean {
  return !product.trackStock || (product.stockQuantity ?? 0) > 0;
}

/** Pode ser pedido agora: marcado disponível, com estoque e com todos os grupos obrigatórios atendíveis. */
export function isProductOrderable(product: ProductState, groups: readonly GroupState[]): boolean {
  return product.isAvailable && hasStock(product) && groups.every(isGroupSatisfiable);
}
