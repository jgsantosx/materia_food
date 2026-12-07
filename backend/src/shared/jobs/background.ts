import { logger } from "@/lib/logger";

/**
 * Execução de tarefas fora do caminho da resposta (ex.: envio de e-mail).
 *
 * Implementação in-process (docs/ARCHITECTURE.md D12): a resposta não espera o
 * SMTP e o tempo de resposta não revela se um e-mail existe na base. Quando
 * houver necessidade de retentativas/persistência, a mesma interface passa a
 * publicar numa fila (BullMQ/Redis) sem mudar os services.
 */

const pending = new Set<Promise<void>>();

export function runInBackground(name: string, task: () => Promise<void>): void {
  const execution: Promise<void> = new Promise<void>((resolve) => setImmediate(resolve))
    .then(task)
    .catch((error: unknown) => logger.error("job.failed", { job: name, error }))
    .finally(() => pending.delete(execution));
  pending.add(execution);
}

/** Aguarda todas as tarefas pendentes (testes e desligamento gracioso). */
export async function drainBackgroundJobs(): Promise<void> {
  while (pending.size > 0) {
    await Promise.allSettled([...pending]);
  }
}
