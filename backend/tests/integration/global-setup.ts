import { execFileSync } from "node:child_process";

import { loadTestEnv } from "./helpers/test-env";

/**
 * Executado uma vez antes da suíte de integração:
 *  1. carrega .env.test e RECUSA rodar fora de um banco *_test;
 *  2. aplica as migrations (papel dono do schema) no banco de testes.
 */
export default function setup(): void {
  loadTestEnv();
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    stdio: ["ignore", "ignore", "inherit"],
    env: process.env,
  });
}
