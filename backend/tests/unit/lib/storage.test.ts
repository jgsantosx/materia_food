import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { createLocalStorage } from "@/lib/storage";

const root = await mkdtemp(path.join(tmpdir(), "fc-storage-unit-"));
const storage = createLocalStorage(root);

afterAll(() => rm(root, { recursive: true, force: true }));

describe("armazenamento local", () => {
  it("grava, lê e apaga sem deixar arquivo temporário", async () => {
    await storage.put("stores/a/products/x.webp", Buffer.from("conteudo"));
    expect((await storage.read("stores/a/products/x.webp"))?.toString()).toBe("conteudo");
    expect(await readdir(path.join(root, "stores/a/products"))).toEqual(["x.webp"]);
    await storage.delete("stores/a/products/x.webp");
    expect(await storage.read("stores/a/products/x.webp")).toBeNull();
    await storage.delete("stores/a/products/x.webp"); // idempotente
  });

  it("recusa chaves que escapam do diretório raiz", async () => {
    for (const key of ["../fora.webp", "stores/../../fora.webp", "/etc/passwd", ""]) {
      await expect(storage.put(key, Buffer.from("x")), key).rejects.toThrow(/inválida/);
    }
  });
});
