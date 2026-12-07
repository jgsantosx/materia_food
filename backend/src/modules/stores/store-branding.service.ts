import type { StoreAccess } from "@/modules/access/access.service";
import { AuditAction, auditTenant } from "@/modules/audit/audit.service";
import { UPLOADS_PER_STORE } from "@/modules/catalog/catalog-shared";
import { IMAGE_PRESETS } from "@/modules/media/image-processing";
import { deleteImageFiles, saveImage } from "@/modules/media/media.service";
import { withTenant } from "@/shared/database/tenant-context";
import { NotFoundError } from "@/shared/errors";
import type { ClientInfo } from "@/shared/security/client-info";
import { enforceRateLimit } from "@/shared/security/rate-limit";

import { storeDto, storeSelect, type StoreDto } from "./stores.dto";

/**
 * Identidade visual da loja (logo e banner do cardápio). Mesmo fluxo das imagens
 * do catálogo: processa e grava fora da transação, troca a URL na transação,
 * apaga o arquivo antigo depois do commit (ou o novo, se a transação falhar).
 * O cardápio público lê os dados da loja a cada requisição: não há cache a invalidar.
 */

export type BrandingImage = "logo" | "banner";

const FIELD = { logo: "logoUrl", banner: "bannerUrl" } as const;

async function replaceImage(
  access: StoreAccess,
  kind: BrandingImage,
  nextUrl: string | null,
  client: ClientInfo,
): Promise<{ store: StoreDto; previous: string | null }> {
  return withTenant(access.tenantId, async (db) => {
    const current = await db.store.findFirst({
      where: { id: access.storeId, tenantId: access.tenantId, deletedAt: null },
      select: { logoUrl: true, bannerUrl: true },
    });
    if (!current) throw new NotFoundError("Loja não encontrada.");
    const field = FIELD[kind];
    const store = await db.store.update({ where: { id: access.storeId }, data: { [field]: nextUrl }, select: storeSelect });
    if (current[field] !== nextUrl) {
      await auditTenant(db, access.tenantId, {
        actorUserId: access.userId,
        action: AuditAction.STORE_UPDATED,
        entityType: "store",
        entityId: access.storeId,
        metadata: { fields: [field] },
        ipAddress: client.ipAddress,
      });
    }
    return { store: storeDto(store), previous: current[field] };
  });
}

export async function setStoreImage(access: StoreAccess, kind: BrandingImage, file: Buffer, client: ClientInfo): Promise<StoreDto> {
  await enforceRateLimit(UPLOADS_PER_STORE, access.storeId, "Limite de envio de imagens por hora atingido para esta loja.");
  const image = await saveImage(access.storeId, "branding", file, IMAGE_PRESETS[kind]);
  let result: { store: StoreDto; previous: string | null };
  try {
    result = await replaceImage(access, kind, image.url, client);
  } catch (error) {
    await deleteImageFiles(image.url);
    throw error;
  }
  await deleteImageFiles(result.previous);
  return result.store;
}

export async function removeStoreImage(access: StoreAccess, kind: BrandingImage, client: ClientInfo): Promise<StoreDto> {
  const result = await replaceImage(access, kind, null, client);
  await deleteImageFiles(result.previous);
  return result.store;
}
