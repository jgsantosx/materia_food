import type { Prisma } from "@/generated/prisma/client";
import type { StoreAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { changedFields } from "@/modules/catalog/catalog-shared";
import { withTenant, type TenantDb } from "@/shared/database/tenant-context";
import { AppError, BusinessRuleError, NotFoundError, ValidationError } from "@/shared/errors";
import { getUniqueViolation } from "@/shared/errors/to-app-error";
import type { ClientInfo } from "@/shared/security/client-info";

import { COUPON_ISSUES, type CouponRule } from "./coupon-rules";
import { COUPONS_PER_STORE, couponRuleIssues, type CreateCouponInput, type UpdateCouponInput } from "./coupons.schemas";

/**
 * Cupons (Fase 5): cadastro pela equipe (coupons.manage) e uso no checkout.
 *
 * Uso concorrente (D10/D30): o resgate é um `UPDATE … SET usage_count + 1
 * WHERE usage_count < usage_limit` na transação do pedido. A linha do cupom
 * fica travada até o commit, então dois pedidos com o último uso não passam
 * juntos e a contagem por cliente lida em seguida já enxerga os pedidos
 * confirmados. Cancelar/recusar o pedido devolve o uso.
 */

export const COUPON_CODE_TAKEN = "COUPON_CODE_TAKEN";
export const COUPON_LIMIT = "COUPON_LIMIT";
export const COUPON_TARGET_INVALID = "COUPON_TARGET_INVALID";
export const COUPON_LIMIT_BELOW_USAGE = "COUPON_LIMIT_BELOW_USAGE";

const couponSelect = {
  id: true,
  code: true,
  description: true,
  discountType: true,
  discountValue: true,
  maxDiscountAmount: true,
  minimumOrderAmount: true,
  scope: true,
  startsAt: true,
  expiresAt: true,
  usageLimit: true,
  usageLimitPerCustomer: true,
  usageCount: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  products: { select: { productId: true } },
  categories: { select: { categoryId: true } },
} as const satisfies Prisma.CouponSelect;
type CouponRow = Prisma.CouponGetPayload<{ select: typeof couponSelect }>;

export type CouponState = "ACTIVE" | "SCHEDULED" | "EXPIRED" | "EXHAUSTED" | "INACTIVE";

export function couponState(row: Pick<CouponRow, "isActive" | "startsAt" | "expiresAt" | "usageLimit" | "usageCount">, now: Date = new Date()): CouponState {
  if (!row.isActive) return "INACTIVE";
  if (row.expiresAt && now >= row.expiresAt) return "EXPIRED";
  if (row.usageLimit !== null && row.usageCount >= row.usageLimit) return "EXHAUSTED";
  if (row.startsAt && now < row.startsAt) return "SCHEDULED";
  return "ACTIVE";
}

function couponDto(row: CouponRow) {
  return {
    id: row.id,
    code: row.code,
    description: row.description,
    discountType: row.discountType,
    discountValue: row.discountValue.toFixed(2),
    maxDiscountAmount: row.maxDiscountAmount?.toFixed(2) ?? null,
    minimumOrderAmount: row.minimumOrderAmount?.toFixed(2) ?? null,
    scope: row.scope,
    productIds: row.products.map((link) => link.productId),
    categoryIds: row.categories.map((link) => link.categoryId),
    startsAt: row.startsAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    usageLimit: row.usageLimit,
    usageLimitPerCustomer: row.usageLimitPerCustomer,
    usageCount: row.usageCount,
    isActive: row.isActive,
    state: couponState(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
export type CouponDto = ReturnType<typeof couponDto>;

function rethrowCodeTaken(error: unknown): never {
  const violation = getUniqueViolation(error);
  if (violation?.constraint === "coupons_store_id_code_key" || violation?.fields?.includes("code")) {
    throw codeTaken();
  }
  throw error;
}

function codeTaken(archived = false): AppError {
  const message = archived
    ? "Este código pertence a um cupom excluído que tem pedidos registrados. Escolha outro código."
    : "Já existe um cupom com este código nesta loja.";
  return new AppError(409, COUPON_CODE_TAKEN, message, {
    details: [{ location: "body", path: "code", message: "código em uso", code: COUPON_CODE_TAKEN }],
  });
}

/** Produtos e categorias precisam ser DESTA loja (e não excluídos). */
async function assertTargets(db: TenantDb, storeId: string, productIds: readonly string[], categoryIds: readonly string[]): Promise<void> {
  // Sequencial: consultas da mesma transação usam a mesma conexão.
  const products = productIds.length ? await db.product.count({ where: { storeId, id: { in: [...new Set(productIds)] }, deletedAt: null } }) : 0;
  const categories = categoryIds.length ? await db.category.count({ where: { storeId, id: { in: [...new Set(categoryIds)] }, deletedAt: null } }) : 0;
  if (products !== new Set(productIds).size || categories !== new Set(categoryIds).size) {
    throw new BusinessRuleError(COUPON_TARGET_INVALID, "Algum produto ou categoria escolhido não existe nesta loja.");
  }
}

async function replaceTargets(db: TenantDb, access: StoreAccess, couponId: string, productIds: readonly string[], categoryIds: readonly string[]) {
  const scope = { tenantId: access.tenantId, storeId: access.storeId, couponId };
  await db.couponProduct.deleteMany({ where: { storeId: access.storeId, couponId } });
  await db.couponCategory.deleteMany({ where: { storeId: access.storeId, couponId } });
  if (productIds.length) await db.couponProduct.createMany({ data: [...new Set(productIds)].map((productId) => ({ ...scope, productId })) });
  if (categoryIds.length) await db.couponCategory.createMany({ data: [...new Set(categoryIds)].map((categoryId) => ({ ...scope, categoryId })) });
}

async function findCoupon(db: TenantDb, storeId: string, couponId: string): Promise<CouponRow> {
  const row = await db.coupon.findFirst({ where: { storeId, id: couponId, deletedAt: null }, select: couponSelect });
  if (!row) throw new NotFoundError("Cupom não encontrado.");
  return row;
}

export async function listCoupons(access: StoreAccess): Promise<CouponDto[]> {
  return withTenant(access.tenantId, async (db) => {
    const rows = await db.coupon.findMany({ where: { storeId: access.storeId, deletedAt: null }, select: couponSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    return rows.map(couponDto);
  });
}

export async function getCoupon(access: StoreAccess, couponId: string): Promise<CouponDto> {
  return withTenant(access.tenantId, async (db) => couponDto(await findCoupon(db, access.storeId, couponId)));
}

export async function createCoupon(access: StoreAccess, input: CreateCouponInput, client: ClientInfo): Promise<CouponDto> {
  return withTenant(access.tenantId, async (db) => {
    const count = await db.coupon.count({ where: { storeId: access.storeId, deletedAt: null } });
    if (count >= COUPONS_PER_STORE) throw new BusinessRuleError(COUPON_LIMIT, `Limite de ${COUPONS_PER_STORE} cupons por loja.`);
    const taken = await db.coupon.findFirst({ where: { storeId: access.storeId, code: input.code }, select: { deletedAt: true } });
    if (taken) throw codeTaken(taken.deletedAt !== null);
    const productIds = input.scope === "ITEMS" ? input.productIds : [];
    const categoryIds = input.scope === "ITEMS" ? input.categoryIds : [];
    await assertTargets(db, access.storeId, productIds, categoryIds);
    const row = await db.coupon
      .create({
        data: {
          tenantId: access.tenantId,
          storeId: access.storeId,
          code: input.code,
          description: input.description,
          discountType: input.discountType,
          discountValue: input.discountValue,
          maxDiscountAmount: input.maxDiscountAmount,
          minimumOrderAmount: input.minimumOrderAmount,
          scope: input.scope,
          startsAt: input.startsAt ? new Date(input.startsAt) : null,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          usageLimit: input.usageLimit,
          usageLimitPerCustomer: input.usageLimitPerCustomer,
          isActive: input.isActive,
        },
        select: { id: true },
      })
      .catch(rethrowCodeTaken);
    await replaceTargets(db, access, row.id, productIds, categoryIds);
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.COUPON_CREATED,
      entityType: "coupon",
      entityId: row.id,
      metadata: { storeId: access.storeId, code: input.code },
      ipAddress: client.ipAddress,
    });
    return couponDto(await findCoupon(db, access.storeId, row.id));
  });
}

export async function updateCoupon(access: StoreAccess, couponId: string, input: UpdateCouponInput, client: ClientInfo): Promise<CouponDto> {
  return withTenant(access.tenantId, async (db) => {
    const current = await findCoupon(db, access.storeId, couponId);
    const discountType = input.discountType ?? current.discountType;
    const next = {
      discountType,
      discountValue: input.discountValue ?? current.discountValue.toFixed(2),
      // Trocar para valor fixo descarta o teto (só existe em percentual).
      maxDiscountAmount:
        input.maxDiscountAmount !== undefined ? input.maxDiscountAmount : discountType === "FIXED_AMOUNT" ? null : (current.maxDiscountAmount?.toFixed(2) ?? null),
      scope: input.scope ?? current.scope,
      productIds: input.productIds ?? current.products.map((link) => link.productId),
      categoryIds: input.categoryIds ?? current.categories.map((link) => link.categoryId),
      startsAt: input.startsAt !== undefined ? input.startsAt : (current.startsAt?.toISOString() ?? null),
      expiresAt: input.expiresAt !== undefined ? input.expiresAt : (current.expiresAt?.toISOString() ?? null),
    };
    const issues = couponRuleIssues(next);
    if (issues.length > 0) {
      throw new ValidationError(
        issues[0]?.message ?? "Dados inválidos.",
        issues.map((issue) => ({ location: "body", path: issue.path, message: issue.message })),
      );
    }
    const usageLimit = input.usageLimit !== undefined ? input.usageLimit : current.usageLimit;
    if (usageLimit !== null && usageLimit < current.usageCount) {
      throw new BusinessRuleError(COUPON_LIMIT_BELOW_USAGE, `O cupom já foi usado ${current.usageCount} vez(es): o limite não pode ser menor que isso.`);
    }
    if (input.code && input.code !== current.code) {
      const taken = await db.coupon.findFirst({ where: { storeId: access.storeId, code: input.code }, select: { deletedAt: true } });
      if (taken) throw codeTaken(taken.deletedAt !== null);
    }
    const productIds = next.scope === "ITEMS" ? next.productIds : [];
    const categoryIds = next.scope === "ITEMS" ? next.categoryIds : [];
    if (input.productIds || input.categoryIds || input.scope) await assertTargets(db, access.storeId, productIds, categoryIds);

    await db.coupon
      .updateMany({
        where: { storeId: access.storeId, id: couponId, deletedAt: null },
        data: {
          ...(input.code !== undefined ? { code: input.code } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.discountType !== undefined ? { discountType: input.discountType } : {}),
          ...(input.discountValue !== undefined ? { discountValue: input.discountValue } : {}),
          ...(input.maxDiscountAmount !== undefined || input.discountType !== undefined ? { maxDiscountAmount: next.maxDiscountAmount } : {}),
          ...(input.minimumOrderAmount !== undefined ? { minimumOrderAmount: input.minimumOrderAmount } : {}),
          ...(input.scope !== undefined ? { scope: input.scope } : {}),
          ...(input.startsAt !== undefined ? { startsAt: input.startsAt ? new Date(input.startsAt) : null } : {}),
          ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt ? new Date(input.expiresAt) : null } : {}),
          ...(input.usageLimit !== undefined ? { usageLimit: input.usageLimit } : {}),
          ...(input.usageLimitPerCustomer !== undefined ? { usageLimitPerCustomer: input.usageLimitPerCustomer } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      })
      .catch(rethrowCodeTaken);
    if (input.productIds || input.categoryIds || input.scope) await replaceTargets(db, access, couponId, productIds, categoryIds);
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.COUPON_UPDATED,
      entityType: "coupon",
      entityId: couponId,
      metadata: { storeId: access.storeId, fields: changedFields(input) },
      ipAddress: client.ipAddress,
    });
    return couponDto(await findCoupon(db, access.storeId, couponId));
  });
}

/**
 * Cupom nunca usado é apagado (o código fica livre). Cupom com uso fica
 * guardado, desativado e oculto: os pedidos continuam apontando para ele.
 */
export async function deleteCoupon(access: StoreAccess, couponId: string, client: ClientInfo): Promise<{ deleted: true; archived: boolean }> {
  return withTenant(access.tenantId, async (db) => {
    const current = await findCoupon(db, access.storeId, couponId);
    const referenced = await db.order.count({ where: { storeId: access.storeId, couponId } });
    if (referenced > 0) {
      await db.coupon.updateMany({ where: { storeId: access.storeId, id: couponId }, data: { deletedAt: new Date(), isActive: false } });
    } else {
      await db.coupon.deleteMany({ where: { storeId: access.storeId, id: couponId } });
    }
    await auditTenant(db, access.tenantId, {
      actorUserId: access.userId,
      action: AuditAction.COUPON_DELETED,
      entityType: "coupon",
      entityId: couponId,
      metadata: { storeId: access.storeId, code: current.code, archived: referenced > 0 },
      ipAddress: client.ipAddress,
    });
    return { deleted: true, archived: referenced > 0 };
  });
}

// -----------------------------------------------------------------------------
// Checkout
// -----------------------------------------------------------------------------

/** Cupom pelo código, para avaliação no checkout (excluídos não existem para o cliente). */
export async function findCouponRule(db: TenantDb, storeId: string, code: string): Promise<CouponRule | null> {
  const row = await db.coupon.findFirst({ where: { storeId, code, deletedAt: null }, select: couponSelect });
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    discountType: row.discountType,
    discountValue: row.discountValue,
    maxDiscountAmount: row.maxDiscountAmount,
    minimumOrderAmount: row.minimumOrderAmount,
    scope: row.scope,
    startsAt: row.startsAt,
    expiresAt: row.expiresAt,
    usageLimit: row.usageLimit,
    usageLimitPerCustomer: row.usageLimitPerCustomer,
    usageCount: row.usageCount,
    isActive: row.isActive,
    productIds: new Set(row.products.map((link) => link.productId)),
    categoryIds: new Set(row.categories.map((link) => link.categoryId)),
  };
}

/** Usos do cupom por este cliente (pedidos cancelados já devolveram o uso). */
export async function customerCouponUsage(db: TenantDb, storeId: string, couponId: string, customerId: string): Promise<number> {
  return db.couponUsage.count({ where: { storeId, couponId, customerId } });
}

/**
 * Resgata um uso na transação do pedido (depois de criar o pedido). Trava a
 * linha do cupom; recusa se esgotou, saiu da vigência ou o cliente já atingiu
 * o limite — e a transação inteira (pedido incluído) é desfeita.
 */
export async function redeemCoupon(
  db: TenantDb,
  scope: { tenantId: string; storeId: string },
  redemption: { rule: CouponRule; orderId: string; customerId: string; discount: Prisma.Decimal },
): Promise<void> {
  const { rule } = redemption;
  const updated = await db.$executeRaw`
    UPDATE coupons
       SET usage_count = usage_count + 1, updated_at = now()
     WHERE store_id = ${scope.storeId}::uuid AND id = ${rule.id}::uuid
       AND deleted_at IS NULL AND is_active
       AND (starts_at IS NULL OR starts_at <= now())
       AND (expires_at IS NULL OR expires_at > now())
       AND (usage_limit IS NULL OR usage_count < usage_limit)`;
  if (updated === 0) throw new BusinessRuleError(COUPON_ISSUES.USAGE_LIMIT, "Este cupom não está mais disponível. Remova-o para continuar.");
  if (rule.usageLimitPerCustomer !== null) {
    const used = await customerCouponUsage(db, scope.storeId, rule.id, redemption.customerId);
    if (used >= rule.usageLimitPerCustomer) {
      throw new BusinessRuleError(COUPON_ISSUES.CUSTOMER_LIMIT, "Este cupom já foi usado por este cliente o número máximo de vezes. Remova-o para continuar.");
    }
  }
  await db.couponUsage.create({
    data: { ...scope, couponId: rule.id, customerId: redemption.customerId, orderId: redemption.orderId, discountAmount: redemption.discount },
  });
}

/** Devolve o uso do cupom de um pedido cancelado/recusado (idempotente). */
export async function releaseCoupon(db: TenantDb, order: { storeId: string; id: string; couponId: string | null }): Promise<void> {
  if (!order.couponId) return;
  const removed = await db.couponUsage.deleteMany({ where: { storeId: order.storeId, orderId: order.id } });
  if (removed.count > 0) {
    await db.$executeRaw`
      UPDATE coupons SET usage_count = GREATEST(usage_count - ${removed.count}, 0), updated_at = now()
       WHERE store_id = ${order.storeId}::uuid AND id = ${order.couponId}::uuid`;
  }
}
