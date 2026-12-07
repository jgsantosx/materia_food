import { z } from "zod";

/**
 * Ponto único de importação do Zod no backend.
 * Configura as mensagens padrão em português (pt-BR) uma única vez.
 */
z.config(z.locales.ptBR());

export { z };
