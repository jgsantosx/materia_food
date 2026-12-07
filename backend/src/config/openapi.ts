import { authRoutes } from "@/modules/auth/auth.openapi";
import { publicCatalogRoutes } from "@/modules/catalog/catalog.openapi";
import { categoryRoutes } from "@/modules/categories/categories.openapi";
import { couponRoutes } from "@/modules/coupons/coupons.openapi";
import { customerRoutes } from "@/modules/customers/customers.openapi";
import { courierRoutes } from "@/modules/delivery/couriers.openapi";
import { deliveryZoneRoutes } from "@/modules/delivery/delivery-zones.openapi";
import { optionGroupRoutes } from "@/modules/option-groups/option-groups.openapi";
import { publicOrderRoutes, staffOrderRoutes } from "@/modules/orders/orders.openapi";
import { productRoutes } from "@/modules/products/products.openapi";
import { sessionCookieName } from "@/modules/auth/session-cookie";
import { healthRoutes } from "@/modules/health/health.openapi";
import { memberRoutes } from "@/modules/members/members.openapi";
import { platformRoutes } from "@/modules/platform/platform.openapi";
import { storeRoutes } from "@/modules/stores/stores.openapi";
import { tenantRoutes } from "@/modules/tenants/tenants.openapi";
import { userRoutes } from "@/modules/users/users.openapi";
import { buildOpenApiDocument, type RouteDoc } from "@/shared/http/openapi";

import { getEnv } from "./env";

/** Rotas documentadas — cada fase acrescenta as rotas dos seus módulos. */
export const openApiRoutes: readonly RouteDoc[] = [
  ...healthRoutes,
  ...authRoutes,
  ...userRoutes,
  ...tenantRoutes,
  ...storeRoutes,
  ...memberRoutes,
  ...categoryRoutes,
  ...productRoutes,
  ...optionGroupRoutes,
  ...publicCatalogRoutes,
  ...publicOrderRoutes,
  ...staffOrderRoutes,
  ...customerRoutes,
  ...deliveryZoneRoutes,
  ...courierRoutes,
  ...couponRoutes,
  ...platformRoutes,
];

let cachedDocument: ReturnType<typeof buildOpenApiDocument> | undefined;

export function getOpenApiDocument() {
  cachedDocument ??= buildOpenApiDocument(
    {
      title: "Food Commerce API",
      version: process.env.APP_VERSION ?? "dev",
      description:
        "API REST multi-tenant do Food Commerce. Respostas no envelope `{ data, meta? }`; erros em `{ error: { code, message, details?, requestId } }`. Valores monetários são strings decimais (\"29.90\"). Autenticação por cookie de sessão HttpOnly; requisições que alteram estado precisam vir da mesma origem ou de uma origem autorizada (CSRF).",
      serverUrl: getEnv().BACKEND_URL,
      sessionCookieName: sessionCookieName(),
      tags: [
        { name: "Health", description: "Monitoramento do serviço" },
        { name: "Autenticação", description: "Cadastro, login, senha e sessões" },
        { name: "Conta", description: "Usuário logado" },
        { name: "Empresas", description: "Empresa (tenant) do usuário" },
        { name: "Lojas", description: "Lojas/unidades da empresa" },
        { name: "Equipe", description: "Membros e convites" },
        { name: "Catálogo", description: "Categorias, produtos, fotos e grupos de adicionais da loja" },
        { name: "Cardápio público", description: "Leitura pública do cardápio e das imagens (sem login)" },
        { name: "Carrinho e pedido (loja virtual)", description: "Carrinho, revisão, checkout sem conta e acompanhamento por token" },
        { name: "Pedidos", description: "Pedidos da loja e máquina de estados" },
        { name: "Cupons", description: "Cupons de desconto da loja" },
        { name: "Clientes", description: "Clientes que pediram na loja" },
        { name: "Entrega", description: "Zonas de entrega, taxas, entregadores e atribuição" },
        { name: "Auditoria", description: "Trilha de operações relevantes" },
        { name: "Plataforma", description: "Administração SaaS (SUPER_ADMIN)" },
      ],
    },
    openApiRoutes,
  );
  return cachedDocument;
}
