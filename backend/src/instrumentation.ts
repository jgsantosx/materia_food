/**
 * Executado uma vez quando o servidor Next.js inicia.
 * O código específico do runtime Node.js fica em instrumentation-node.ts
 * (o Next compila este arquivo também para o runtime Edge).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
