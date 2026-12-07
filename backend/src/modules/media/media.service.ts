import { randomUUID } from "node:crypto";

import { logger } from "@/lib/logger";
import { getStorage } from "@/lib/storage";

import { processImage, type ImagePreset } from "./image-processing";

/**
 * Imagens públicas do catálogo. Chave gerada pelo servidor:
 *   stores/{storeId}/{products|categories|branding}/{uuid}.webp      (grande)
 *   stores/{storeId}/{products|categories|branding}/{uuid}.sm.webp   (miniatura)
 * Servidas em /api/v1/public/media/{chave} com cache imutável: uma imagem
 * nova sempre ganha uma chave nova (UUID aleatório), então nunca há cache velho.
 */

export type MediaKind = "products" | "categories" | "branding";

export const MEDIA_ROUTE_PREFIX = "/api/v1/public/media/";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export const MEDIA_KEY_PATTERN = new RegExp(`^stores/${UUID}/(?:products|categories|branding)/${UUID}(?:\\.sm)?\\.webp$`);

export interface StoredImage {
  url: string;
  width: number;
  height: number;
}

function keyFromUrl(url: string): string | null {
  if (!url.startsWith(MEDIA_ROUTE_PREFIX)) return null;
  const key = url.slice(MEDIA_ROUTE_PREFIX.length);
  return MEDIA_KEY_PATTERN.test(key) ? key : null;
}

/** URL da miniatura derivada da URL principal (convenção controlada só aqui). */
export function thumbnailUrl(url: string | null): string | null {
  if (!url) return null;
  return keyFromUrl(url) ? url.replace(/\.webp$/, ".sm.webp") : url;
}

/** Processa (CPU) e grava as duas versões. Chamar FORA de transações de banco. */
export async function saveImage(storeId: string, kind: MediaKind, data: Buffer, preset: ImagePreset): Promise<StoredImage> {
  const image = await processImage(data, preset);
  const base = `stores/${storeId}/${kind}/${randomUUID()}`;
  const storage = getStorage();
  await storage.put(`${base}.webp`, image.large);
  await storage.put(`${base}.sm.webp`, image.small);
  return { url: `${MEDIA_ROUTE_PREFIX}${base}.webp`, width: image.width, height: image.height };
}

/** Remove os arquivos de uma imagem. Falhas só são logadas (arquivo órfão não quebra nada). */
export async function deleteImageFiles(url: string | null | undefined): Promise<void> {
  const key = url ? keyFromUrl(url) : null;
  if (!key) return;
  const storage = getStorage();
  try {
    await storage.delete(key);
    await storage.delete(key.replace(/\.webp$/, ".sm.webp"));
  } catch (error) {
    logger.warn("media.delete_failed", { error });
  }
}

export async function readMedia(key: string): Promise<Buffer | null> {
  if (!MEDIA_KEY_PATTERN.test(key)) return null;
  return getStorage().read(key);
}
