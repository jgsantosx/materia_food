import sharp, { type Metadata } from "sharp";

import { BusinessRuleError } from "@/shared/errors";

/**
 * Normalização de imagens enviadas pelos estabelecimentos.
 *
 * Toda imagem é DECODIFICADA E REGRAVADA: o arquivo servido nunca é o original.
 * Isso remove metadados (EXIF com GPS, nome do aparelho — LGPD), neutraliza
 * arquivos "poliglotas" (imagem + HTML/script) e padroniza o formato (WebP, bem
 * menor que JPEG/PNG para fotos), em dois tamanhos para carregamento rápido no
 * celular. Formato real decidido pelos bytes, não pela extensão nem pelo
 * Content-Type declarados.
 */

export const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const INVALID_IMAGE = "INVALID_IMAGE";

const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp"]);
/** Teto de pixels decodificados (protege contra "bombas" de descompressão). */
const MAX_INPUT_PIXELS = 40_000_000;
const MIN_DIMENSION = 200;

export interface ImagePreset {
  large: number;
  small: number;
}

export const IMAGE_PRESETS = {
  product: { large: 1280, small: 480 },
  category: { large: 800, small: 320 },
  logo: { large: 512, small: 192 },
  banner: { large: 1600, small: 800 },
} as const satisfies Record<string, ImagePreset>;

export interface ProcessedImage {
  large: Buffer;
  small: Buffer;
  width: number;
  height: number;
}

function invalid(message: string): BusinessRuleError {
  return new BusinessRuleError(INVALID_IMAGE, message);
}

/** Assinatura dos formatos aceitos (verificação barata antes de decodificar). */
export function sniffImageFormat(data: Buffer): "jpeg" | "png" | "webp" | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "jpeg";
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (data.length >= 12 && data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

export async function processImage(data: Buffer, preset: ImagePreset): Promise<ProcessedImage> {
  if (!sniffImageFormat(data)) throw invalid("Formato não suportado. Envie uma foto em JPEG, PNG ou WebP.");

  const source = () => sharp(data, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", animated: false });
  let metadata: Metadata;
  try {
    metadata = await source().metadata();
  } catch {
    throw invalid("Não foi possível ler a imagem. O arquivo pode estar corrompido ou ser grande demais.");
  }
  if (!metadata.format || !ACCEPTED_FORMATS.has(metadata.format)) {
    throw invalid("Formato não suportado. Envie uma foto em JPEG, PNG ou WebP.");
  }
  if (!metadata.width || !metadata.height || Math.min(metadata.width, metadata.height) < MIN_DIMENSION) {
    throw invalid(`A imagem precisa ter pelo menos ${MIN_DIMENSION}×${MIN_DIMENSION} pixels.`);
  }

  const render = (size: number, quality: number) =>
    source()
      .rotate() // aplica a orientação do EXIF antes de descartá-lo
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .webp({ quality, effort: 4 })
      .toBuffer({ resolveWithObject: true });

  try {
    const large = await render(preset.large, 82);
    const small = await render(preset.small, 78);
    return { large: large.data, small: small.data, width: large.info.width, height: large.info.height };
  } catch {
    throw invalid("Não foi possível processar a imagem.");
  }
}
