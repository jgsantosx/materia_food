import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { IMAGE_PRESETS, processImage, sniffImageFormat } from "@/modules/media/image-processing";
import { MEDIA_KEY_PATTERN, thumbnailUrl } from "@/modules/media/media.service";

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 10, g: 120, b: 60 } } });

describe("processamento de imagens", () => {
  it("identifica o formato pelos bytes, não pelo nome", async () => {
    expect(sniffImageFormat(await solid(10, 10).jpeg().toBuffer())).toBe("jpeg");
    expect(sniffImageFormat(await solid(10, 10).png().toBuffer())).toBe("png");
    expect(sniffImageFormat(await solid(10, 10).webp().toBuffer())).toBe("webp");
    expect(sniffImageFormat(await solid(10, 10).gif().toBuffer())).toBeNull();
    expect(sniffImageFormat(Buffer.from("<svg/>"))).toBeNull();
    expect(sniffImageFormat(Buffer.alloc(0))).toBeNull();
  });

  it("aplica a orientação do EXIF e depois descarta todos os metadados", async () => {
    // 600×300 "deitada" com orientação 6 (girar 90°) = foto em pé tirada no celular.
    const input = await solid(600, 300).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const output = await processImage(input, IMAGE_PRESETS.product);
    const meta = await sharp(output.large).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 300, height: 600 });
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
  });

  it("reduz sem ampliar: grande até o preset, miniatura menor", async () => {
    const big = await processImage(await solid(3000, 2000).png().toBuffer(), IMAGE_PRESETS.product);
    expect([big.width, big.height]).toEqual([1280, 853]);
    expect((await sharp(big.small).metadata()).width).toBe(480);

    const small = await processImage(await solid(400, 300).jpeg().toBuffer(), IMAGE_PRESETS.product);
    expect([small.width, small.height]).toEqual([400, 300]);
  });

  it("recusa imagens menores que 200 px e arquivos corrompidos", async () => {
    await expect(processImage(await solid(199, 400).jpeg().toBuffer(), IMAGE_PRESETS.product)).rejects.toMatchObject({ code: "INVALID_IMAGE" });
    const truncated = (await solid(800, 800).jpeg().toBuffer()).subarray(0, 300);
    await expect(processImage(truncated, IMAGE_PRESETS.product)).rejects.toMatchObject({ code: "INVALID_IMAGE" });
  });
});

describe("chaves de mídia", () => {
  const uuid = "0190f5a2-1b2c-7d3e-8f40-123456789abc";

  it("aceita só o formato gerado pelo servidor", () => {
    expect(MEDIA_KEY_PATTERN.test(`stores/${uuid}/products/${uuid}.webp`)).toBe(true);
    expect(MEDIA_KEY_PATTERN.test(`stores/${uuid}/branding/${uuid}.sm.webp`)).toBe(true);
    for (const key of [`stores/${uuid}/../${uuid}.webp`, `stores/${uuid}/outros/${uuid}.webp`, `stores/${uuid}/products/${uuid}.png`, `/stores/${uuid}/products/${uuid}.webp`]) {
      expect(MEDIA_KEY_PATTERN.test(key), key).toBe(false);
    }
  });

  it("deriva a miniatura só de URLs próprias", () => {
    const url = `/api/v1/public/media/stores/${uuid}/products/${uuid}.webp`;
    expect(thumbnailUrl(url)).toBe(url.replace(".webp", ".sm.webp"));
    expect(thumbnailUrl("https://cdn.exemplo.com/foto.webp")).toBe("https://cdn.exemplo.com/foto.webp");
    expect(thumbnailUrl(null)).toBeNull();
  });
});
