/*
  Warnings:

  - You are about to drop the `password_reset_tokens` table. If the table is not empty, all the data it contains will be lost.

*/
-- CreateEnum
CREATE TYPE "UserTokenPurpose" AS ENUM ('SIGNUP', 'INVITATION', 'PASSWORD_RESET');

-- DropForeignKey
ALTER TABLE "password_reset_tokens" DROP CONSTRAINT "password_reset_tokens_user_id_fkey";

-- DropTable
DROP TABLE "password_reset_tokens";

-- CreateTable
CREATE TABLE "user_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "UserTokenPurpose" NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_tokens_token_hash_key" ON "user_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "user_tokens_user_id_purpose_idx" ON "user_tokens"("user_id", "purpose");

-- CreateIndex
CREATE INDEX "user_tokens_expires_at_idx" ON "user_tokens"("expires_at");

-- AddForeignKey
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =============================================================================
-- Escrito à mão (o Prisma não modela CHECKs, funções nem políticas de RLS)
-- =============================================================================

ALTER TABLE "user_tokens"
  ADD CONSTRAINT "user_tokens_expiry_check" CHECK ("expires_at" > "created_at");

ALTER TABLE "users"
  ADD CONSTRAINT "users_password_hash_check" CHECK (length("password_hash") >= 1);

-- OWNER responde pelo tenant inteiro: não pode ser restrito a uma unidade.
ALTER TABLE "memberships"
  ADD CONSTRAINT "memberships_owner_tenant_wide_check" CHECK ("role_key" <> 'OWNER' OR "store_id" IS NULL);

-- -----------------------------------------------------------------------------
-- Row-Level Security (docs/ARCHITECTURE.md §7, camada 4)
--
-- O tenant da transação vem de `SELECT set_config('app.tenant_id', $1, true)`,
-- executado pelo backend no início de cada transação de tenant (withTenant).
-- `true` = escopo da transação: seguro com pool de conexões.
--
-- Sem contexto, app_current_tenant_id() é NULL e `tenant_id = NULL` nunca é
-- verdadeiro: a consulta que "esqueceu" o tenant não enxerga nem grava nada.
-- FORCE aplica as políticas também ao dono das tabelas (food_owner).
--
-- Fora do RLS, por serem diretórios usados ANTES de o tenant ser conhecido:
--   stores       (slug/domínio → loja → tenant; storeId da URL → tenant)
--   memberships  (sessão → vínculos do usuário em todos os tenants)
-- Ambas continuam protegidas pelas camadas 1–3 (resolução no servidor, escopo
-- obrigatório nos repositories e FKs compostas).
-- -----------------------------------------------------------------------------

CREATE FUNCTION app_current_tenant_id() RETURNS uuid
  LANGUAGE sql
  STABLE
  PARALLEL SAFE
AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

COMMENT ON FUNCTION app_current_tenant_id() IS
  'Tenant da transação atual (set_config app.tenant_id), ou NULL fora de um contexto de tenant.';

DO $$
DECLARE
  tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'store_settings', 'store_opening_hours',
    'customers', 'addresses',
    'categories', 'products', 'product_images',
    'option_groups', 'product_options', 'product_option_groups',
    'carts', 'cart_items', 'cart_item_options',
    'orders', 'order_items', 'order_item_options', 'order_status_history',
    'payments', 'payment_events',
    'delivery_zones', 'couriers', 'deliveries',
    'coupons', 'coupon_products', 'coupon_categories', 'coupon_usages'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',
      tenant_table
    );
  END LOOP;
END
$$;

-- Auditoria: tenant_id NULL = ação de plataforma (login, criação de conta, ações
-- do SUPER_ADMIN sem tenant). Fora de contexto só se veem/gravam registros de
-- plataforma; dentro de um tenant, só os daquele tenant.
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "audit_logs"
  USING ("tenant_id" IS NOT DISTINCT FROM app_current_tenant_id())
  WITH CHECK ("tenant_id" IS NOT DISTINCT FROM app_current_tenant_id());
