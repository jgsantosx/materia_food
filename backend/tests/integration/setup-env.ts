import { loadTestEnv } from "./helpers/test-env";

// Cada worker do Vitest carrega o ambiente de teste antes de importar os módulos.
loadTestEnv();
