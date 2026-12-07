import { tmpdir } from "node:os";
import path from "node:path";

import { config } from "dotenv";

export const TEST_STORAGE_DIR = path.join(tmpdir(), "fc-media-test");

const TEST_DEFAULTS: Record<string, string> = {
  NODE_ENV: "test",
  FRONTEND_URL: "http://localhost:3000",
  BACKEND_URL: "http://localhost:4000",
  AUTH_SECRET: "integration-tests-secret-0123456789abcdef",
  LOG_LEVEL: "silent",
};

/** Carrega .env.test e garante que os testes só tocam um banco cujo nome termina em _test. */
export function loadTestEnv(): void {
  config({ path: ".env.test", override: true, quiet: true });
  const env = process.env as Record<string, string | undefined>;
  for (const [key, value] of Object.entries(TEST_DEFAULTS)) env[key] ??= value;
  env.NODE_ENV = "test";
  // Imagens enviadas nos testes: diretório temporário próprio, limpo pelo global-setup.
  env.STORAGE_DIR ??= TEST_STORAGE_DIR;

  for (const key of ["DATABASE_URL", "DATABASE_MIGRATION_URL"]) {
    const url = process.env[key];
    if (!url) throw new Error(`${key} ausente: copie .env.test.example para .env.test`);
    const database = new URL(url).pathname.replace(/^\//, "");
    if (!database.endsWith("_test")) {
      throw new Error(`Recusado: testes de integração só rodam em bancos *_test (${key} aponta para "${database}").`);
    }
  }
}
