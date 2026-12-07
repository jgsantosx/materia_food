import { describe, expect, it } from "vitest";

import { getLiveness, getReadiness, type HealthDependencies } from "@/modules/health/health.service";

const up = () => Promise.resolve();
const down = () => Promise.reject(new Error("connect ECONNREFUSED 10.0.0.5:5432"));

describe("getReadiness", () => {
  it("ok quando banco e Redis respondem", async () => {
    const report = await getReadiness({ pingDatabase: up, pingRedis: up });
    expect(report.status).toBe("ok");
    expect(report.checks.database.status).toBe("up");
    expect(report.checks.redis.status).toBe("up");
  });

  it("unavailable quando o banco está fora", async () => {
    const report = await getReadiness({ pingDatabase: down, pingRedis: up });
    expect(report.status).toBe("unavailable");
    expect(report.checks.database.status).toBe("down");
  });

  it("degraded quando apenas o Redis está fora (Redis é opcional)", async () => {
    const report = await getReadiness({ pingDatabase: up, pingRedis: down });
    expect(report.status).toBe("degraded");
  });

  it("disabled quando o Redis não está configurado", async () => {
    const report = await getReadiness({ pingDatabase: up, pingRedis: null });
    expect(report.status).toBe("ok");
    expect(report.checks.redis).toEqual({ status: "disabled" });
  });

  it("não expõe detalhes internos (hosts, mensagens) na resposta", async () => {
    const report = await getReadiness({ pingDatabase: down, pingRedis: null });
    expect(JSON.stringify(report)).not.toContain("10.0.0.5");
  });

  it("considera down uma dependência que não responde dentro do timeout", async () => {
    const hang: HealthDependencies["pingDatabase"] = () => new Promise(() => undefined);
    const startedAt = Date.now();
    const report = await getReadiness({ pingDatabase: hang, pingRedis: null });
    expect(report.checks.database.status).toBe("down");
    expect(Date.now() - startedAt).toBeLessThan(5_000);
  });
});

describe("getLiveness", () => {
  it("responde sem consultar dependências", () => {
    expect(getLiveness()).toMatchObject({ status: "ok" });
  });
});
