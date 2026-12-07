import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { getEnv } from "@/config/env";

/**
 * Armazenamento de arquivos (imagens do catálogo) atrás de uma interface:
 * hoje disco local (volume Docker `media_data`); um adaptador S3 pode entrar
 * depois sem mudar os módulos (necessário com várias instâncias do backend).
 *
 * As chaves são geradas pelo servidor e validadas por quem chama; mesmo assim o
 * driver recusa qualquer caminho que escape do diretório raiz.
 */
export interface StorageDriver {
  put(key: string, data: Buffer): Promise<void>;
  read(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

class LocalDiskStorage implements StorageDriver {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    const target = path.resolve(this.root, key);
    if (!target.startsWith(this.root + path.sep)) throw new Error("Chave de armazenamento inválida.");
    return target;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const target = this.resolve(key);
    await mkdir(path.dirname(target), { recursive: true });
    // Escrita atômica: quem lê nunca vê um arquivo pela metade.
    const temporary = `${target}.${randomBytes(6).toString("hex")}.tmp`;
    await writeFile(temporary, data, { mode: 0o640 });
    await rename(temporary, target);
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.resolve(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }
}

export function createLocalStorage(root: string): StorageDriver {
  return new LocalDiskStorage(path.resolve(root));
}

let driver: StorageDriver | undefined;

export function getStorage(): StorageDriver {
  driver ??= createLocalStorage(getEnv().STORAGE_DIR);
  return driver;
}

/** Somente para testes. */
export function setStorage(replacement: StorageDriver | undefined): void {
  driver = replacement;
}
