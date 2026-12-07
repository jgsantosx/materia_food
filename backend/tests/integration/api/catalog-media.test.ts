import { readdir } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { GET as mediaRoute } from "@/app/api/v1/public/media/[...key]/route";
import { DELETE as brandingDelete, PUT as brandingPut } from "@/app/api/v1/stores/[storeId]/branding/[image]/route";
import { PUT as categoryImagePut } from "@/app/api/v1/stores/[storeId]/categories/[categoryId]/image/route";
import { POST as categoriesPost } from "@/app/api/v1/stores/[storeId]/categories/route";
import { PUT as reorderImagesRoute } from "@/app/api/v1/stores/[storeId]/products/[productId]/images/order/route";
import { DELETE as imageDelete, PATCH as imagePatch } from "@/app/api/v1/stores/[storeId]/products/[productId]/images/[imageId]/route";
import { POST as imagesPost } from "@/app/api/v1/stores/[storeId]/products/[productId]/images/route";
import { DELETE as productDelete } from "@/app/api/v1/stores/[storeId]/products/[productId]/route";
import { POST as productsPost } from "@/app/api/v1/stores/[storeId]/products/route";
import { getEnv } from "@/config/env";

import { call } from "../helpers/api";
import { createTenantFixture, memberWithRole, useApiTestEnvironment, type TenantFixture } from "../helpers/actors";

useApiTestEnvironment();

const MEDIA_PREFIX = "/api/v1/public/media/";

/** Foto JPEG de verdade, com EXIF (marca da câmera) para provar que é removido. */
async function jpegPhoto(width = 2000, height = 1500): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .jpeg({ quality: 80 })
    .withExif({ IFD0: { Make: "CameraSecreta", Model: "Modelo-123" } })
    .toBuffer();
}

function form(file: Buffer | string, fields: Record<string, string> = {}, filename = "foto.jpg", type = "image/jpeg"): FormData {
  const data = new FormData();
  data.set("file", new Blob([typeof file === "string" ? file : new Uint8Array(file)], { type }), filename);
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function productFixture(tenant: TenantFixture) {
  const category = await call(categoriesPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId }, body: { name: "Lanches" } });
  const product = await call(productsPost, "POST", "/x", {
    cookie: tenant.cookie,
    params: { storeId: tenant.storeId },
    body: { categoryId: category.body.data.id, name: "X-Burger", price: "29.90" },
  });
  return { categoryId: category.body.data.id as string, productId: product.body.data.id as string };
}

function fetchMedia(url: string) {
  const key = url.slice(MEDIA_PREFIX.length);
  return call(mediaRoute, "GET", url, { params: { key: key.split("/") } as unknown as Record<string, string> });
}

async function storedFiles(storeId: string): Promise<string[]> {
  const root = path.resolve(getEnv().STORAGE_DIR, "stores", storeId);
  const files: string[] = [];
  for (const kind of ["products", "categories", "branding"]) {
    try {
      files.push(...(await readdir(path.join(root, kind))).map((name) => `${kind}/${name}`));
    } catch {
      // pasta ainda não criada
    }
  }
  return files.sort();
}

describe("imagens do catálogo", () => {
  it("foto do produto: convertida para WebP em 2 tamanhos, sem EXIF, servida com cache imutável", async () => {
    const tenant = await createTenantFixture("fotos");
    const { productId } = await productFixture(tenant);

    const response = await call(imagesPost, "POST", "/x", {
      cookie: tenant.cookie,
      params: { storeId: tenant.storeId, productId },
      form: form(await jpegPhoto(), { altText: "Hambúrguer com queijo" }),
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const image = response.body.data as { id: string; url: string; thumbnailUrl: string; altText: string };
    expect(image.url).toMatch(new RegExp(`^${MEDIA_PREFIX}stores/${tenant.storeId}/products/[0-9a-f-]{36}\\.webp$`));
    expect(image.thumbnailUrl).toBe(image.url.replace(/\.webp$/, ".sm.webp"));
    expect(image.altText).toBe("Hambúrguer com queijo");

    const large = await fetchMedia(image.url);
    expect(large.status).toBe(200);
    expect(large.headers.get("content-type")).toBe("image/webp");
    expect(large.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    const largeMeta = await sharp(large.bytes).metadata();
    expect(largeMeta).toMatchObject({ format: "webp", width: 1280, height: 960 });
    expect(largeMeta.exif).toBeUndefined();
    expect(large.bytes.includes(Buffer.from("CameraSecreta"))).toBe(false);

    const small = await fetchMedia(image.thumbnailUrl);
    expect((await sharp(small.bytes).metadata()).width).toBe(480);
  });

  it("recusa o que não é imagem válida: texto renomeado, SVG, GIF, imagem pequena, corrompida, grande demais, sem multipart", async () => {
    const tenant = await createTenantFixture("recusas");
    const { productId } = await productFixture(tenant);
    const upload = (data: FormData) => call(imagesPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, productId }, form: data });
    const expectInvalid = async (data: FormData) => {
      const response = await upload(data);
      expect(response.status).toBe(422);
      expect(response.body.error.code).toBe("INVALID_IMAGE");
    };

    await expectInvalid(form("<html><script>alert(1)</script></html>", {}, "foto.jpg", "image/jpeg"));
    await expectInvalid(form('<svg xmlns="http://www.w3.org/2000/svg"></svg>', {}, "foto.svg", "image/svg+xml"));
    await expectInvalid(form(await sharp({ create: { width: 300, height: 300, channels: 3, background: "#fff" } }).gif().toBuffer(), {}, "a.gif", "image/gif"));
    await expectInvalid(form(await jpegPhoto(150, 150)));
    const truncated = await jpegPhoto();
    await expectInvalid(form(truncated.subarray(0, 600)));

    const huge = Buffer.concat([await jpegPhoto(), Buffer.alloc(9 * 1024 * 1024)]);
    expect((await upload(form(huge))).status).toBe(413);
    expect((await upload(new FormData())).status).toBe(400);

    const json = await call(imagesPost, "POST", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, productId }, body: { file: "x" } });
    expect(json.status).toBe(415);

    expect(await storedFiles(tenant.storeId)).toEqual([]); // nada gravado em disco
  });

  it("limite de 10 fotos, reordenação (capa), edição do texto e remoção apaga os arquivos", async () => {
    const tenant = await createTenantFixture("galeria");
    const { productId } = await productFixture(tenant);
    const params = { storeId: tenant.storeId, productId };
    const photo = await jpegPhoto(400, 300);

    const ids: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      const response = await call(imagesPost, "POST", "/x", { cookie: tenant.cookie, params, form: form(photo) });
      expect(response.status).toBe(201);
      ids.push(response.body.data.id);
    }
    const eleventh = await call(imagesPost, "POST", "/x", { cookie: tenant.cookie, params, form: form(photo) });
    expect(eleventh.status).toBe(422);
    expect(eleventh.body.error.code).toBe("CATALOG_LIMIT_REACHED");
    expect(await storedFiles(tenant.storeId)).toHaveLength(20); // a 11ª não deixou arquivo para trás

    const reversed = [...ids].reverse();
    const reordered = await call(reorderImagesRoute, "PUT", "/x", { cookie: tenant.cookie, params, body: { imageIds: reversed } });
    expect(reordered.body.data.map((image: { id: string }) => image.id)).toEqual(reversed);

    const edited = await call(imagePatch, "PATCH", "/x", { cookie: tenant.cookie, params: { ...params, imageId: ids[0] as string }, body: { altText: "Capa" } });
    expect(edited.body.data.altText).toBe("Capa");

    expect((await call(imageDelete, "DELETE", "/x", { cookie: tenant.cookie, params: { ...params, imageId: ids[0] as string } })).status).toBe(204);
    expect(await storedFiles(tenant.storeId)).toHaveLength(18);

    // Excluir o produto apaga as fotos restantes.
    expect((await call(productDelete, "DELETE", "/x", { cookie: tenant.cookie, params })).status).toBe(204);
    expect(await storedFiles(tenant.storeId)).toEqual([]);
  });

  it("imagem da categoria e identidade da loja (logo/banner): troca apaga o arquivo anterior", async () => {
    const tenant = await createTenantFixture("identidade");
    const { categoryId } = await productFixture(tenant);

    const first = await call(categoryImagePut, "PUT", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, categoryId }, form: form(await jpegPhoto()) });
    expect(first.status).toBe(200);
    expect((await sharp((await fetchMedia(first.body.data.imageUrl)).bytes).metadata()).width).toBe(800);
    const second = await call(categoryImagePut, "PUT", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, categoryId }, form: form(await jpegPhoto()) });
    expect(second.body.data.imageUrl).not.toBe(first.body.data.imageUrl);
    expect((await fetchMedia(first.body.data.imageUrl)).status).toBe(404);

    const logo = await call(brandingPut, "PUT", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, image: "logo" }, form: form(await jpegPhoto(800, 800)) });
    expect(logo.status).toBe(200);
    expect(logo.body.data.logoUrl).toMatch(/\/branding\/.+\.webp$/);
    expect((await sharp((await fetchMedia(logo.body.data.logoUrl)).bytes).metadata()).width).toBe(512);
    const banner = await call(brandingPut, "PUT", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, image: "banner" }, form: form(await jpegPhoto(2400, 800)) });
    expect((await sharp((await fetchMedia(banner.body.data.bannerUrl)).bytes).metadata()).width).toBe(1600);

    const removed = await call(brandingDelete, "DELETE", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, image: "logo" } });
    expect(removed.body.data.logoUrl).toBeNull();
    expect((await fetchMedia(logo.body.data.logoUrl)).status).toBe(404);
    expect((await call(brandingPut, "PUT", "/x", { cookie: tenant.cookie, params: { storeId: tenant.storeId, image: "favicon" }, form: form(await jpegPhoto()) })).status).toBe(400);

    // Logo/banner exigem store.settings.manage; a cozinha não pode.
    const kitchen = await memberWithRole(tenant.tenantId, "KITCHEN", tenant.storeId);
    expect((await call(brandingPut, "PUT", "/x", { cookie: kitchen.cookie, params: { storeId: tenant.storeId, image: "logo" }, form: form(await jpegPhoto()) })).status).toBe(403);
  });

  it("rota pública de mídia só serve chaves no formato gerado pelo servidor", async () => {
    for (const key of [
      "../../etc/passwd",
      "stores/../../../etc/passwd",
      "stores/x/products/y.webp",
      `stores/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}/products/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}.png`,
      `stores/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}/products/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}.webp`,
    ]) {
      const response = await call(mediaRoute, "GET", "/x", { params: { key: key.split("/") } as unknown as Record<string, string> });
      expect(response.status, key).toBe(404);
    }
  });
});
