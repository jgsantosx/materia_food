import type { RoleKey, RoleScope } from "@/generated/prisma/enums";

/**
 * Matriz RBAC — fonte da verdade (docs/ARCHITECTURE.md §8).
 *
 * O seed (prisma/seed.ts → seedAccessControl) sincroniza estas definições com as
 * tabelas roles, permissions e role_permissions de forma idempotente. Em tempo
 * de execução a autorização lê o banco; um teste garante que banco e código
 * nunca divergem. Mudou a matriz? Altere aqui e rode o seed (o job `migrate`
 * do Docker faz isso a cada deploy).
 */

export const PERMISSIONS = {
  // Plataforma (SUPER_ADMIN)
  "platform.tenants.manage": "Criar, consultar, editar e suspender empresas (tenants)",
  "platform.stores.manage": "Alterar o status de qualquer loja (ex.: desativar)",
  "platform.audit.read": "Consultar a trilha de auditoria da plataforma",

  // Empresa (tenant)
  "tenant.manage": "Editar os dados cadastrais da empresa",
  "stores.create": "Criar novas lojas/unidades na empresa",
  "store.members.manage": "Convidar, alterar e remover membros da equipe",
  "audit.read": "Consultar a trilha de auditoria da empresa",

  // Loja
  "store.read": "Visualizar os dados da loja",
  "store.settings.manage": "Editar dados, endereço, status, tema, horários e formas de pagamento da loja",
  "catalog.manage": "Gerenciar categorias, produtos e adicionais",
  "catalog.availability.update": "Esgotar e reativar produtos e adicionais",
  "orders.read": "Visualizar pedidos",
  "orders.accept": "Aceitar ou rejeitar pedidos",
  "orders.prepare": "Marcar pedidos em preparo e prontos",
  "orders.dispatch": "Despachar e concluir pedidos (saiu para entrega, entregue, retirado)",
  "orders.cancel": "Cancelar pedidos",
  "customers.read": "Visualizar clientes",
  "customers.manage": "Exportar e anonimizar dados de clientes (LGPD)",
  "delivery.manage": "Gerenciar zonas de entrega, entregadores e atribuições",
  "coupons.manage": "Gerenciar cupons",
  "payments.read": "Visualizar pagamentos",
  "payments.manage": "Registrar baixa manual e estornar pagamentos",
  "reports.read": "Consultar relatórios",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

export interface RoleDefinition {
  key: RoleKey;
  name: string;
  description: string;
  scope: RoleScope;
  permissions: readonly PermissionKey[];
}

const OPERATIONS_COMMON: readonly PermissionKey[] = ["store.read", "orders.read"];

export const ROLE_DEFINITIONS: readonly RoleDefinition[] = [
  {
    key: "SUPER_ADMIN",
    name: "Administrador da plataforma",
    description: "Administra a plataforma. Não tem acesso implícito aos dados operacionais das lojas.",
    scope: "PLATFORM",
    permissions: ["platform.tenants.manage", "platform.stores.manage", "platform.audit.read"],
  },
  {
    key: "OWNER",
    name: "Proprietário",
    description: "Responsável pela empresa: acesso total às suas lojas, equipe e dados.",
    scope: "TENANT",
    permissions: [
      "tenant.manage", "stores.create", "store.members.manage", "audit.read",
      "store.read", "store.settings.manage",
      "catalog.manage", "catalog.availability.update",
      "orders.read", "orders.accept", "orders.prepare", "orders.dispatch", "orders.cancel",
      "customers.read", "customers.manage",
      "delivery.manage", "coupons.manage",
      "payments.read", "payments.manage",
      "reports.read",
    ],
  },
  {
    key: "MANAGER",
    name: "Gerente",
    description: "Gerencia a operação: loja, cardápio, pedidos, entregas, cupons e pagamentos.",
    scope: "TENANT",
    permissions: [
      "store.read", "store.settings.manage",
      "catalog.manage", "catalog.availability.update",
      "orders.read", "orders.accept", "orders.prepare", "orders.dispatch", "orders.cancel",
      "customers.read",
      "delivery.manage", "coupons.manage",
      "payments.read", "payments.manage",
      "reports.read",
    ],
  },
  {
    key: "ATTENDANT",
    name: "Atendente",
    description: "Atende pedidos: aceita, acompanha, despacha e cancela.",
    scope: "TENANT",
    permissions: [
      ...OPERATIONS_COMMON,
      "catalog.availability.update",
      "orders.accept", "orders.prepare", "orders.dispatch", "orders.cancel",
      "customers.read", "delivery.manage", "payments.read",
    ],
  },
  {
    key: "KITCHEN",
    name: "Cozinha",
    description: "Prepara pedidos no KDS e pode esgotar itens.",
    scope: "TENANT",
    permissions: [...OPERATIONS_COMMON, "catalog.availability.update", "orders.prepare"],
  },
  {
    key: "DELIVERY",
    name: "Entregador",
    description: "Visualiza e conclui as entregas atribuídas a ele.",
    scope: "TENANT",
    permissions: [...OPERATIONS_COMMON, "orders.dispatch"],
  },
  {
    key: "CUSTOMER",
    name: "Cliente",
    description: "Conta opcional do consumidor final. O vínculo com a loja é o cadastro de cliente.",
    scope: "CUSTOMER",
    permissions: [],
  },
];

/** Papéis que um OWNER pode atribuir à equipe. */
export const TEAM_ROLE_KEYS = ["OWNER", "MANAGER", "ATTENDANT", "KITCHEN", "DELIVERY"] as const;
export type TeamRoleKey = (typeof TEAM_ROLE_KEYS)[number];

export function roleDefinition(key: RoleKey): RoleDefinition {
  const definition = ROLE_DEFINITIONS.find((role) => role.key === key);
  if (!definition) throw new Error(`Papel sem definição: ${key}`);
  return definition;
}
