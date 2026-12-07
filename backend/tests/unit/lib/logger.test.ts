import { describe, expect, it } from "vitest";

import { createLogger, redact, type LogLevel } from "@/lib/logger";

function captureLogger(level: "debug" | "info" | "warn" | "error" | "silent" = "debug") {
  const lines: Array<{ level: LogLevel; entry: Record<string, unknown> }> = [];
  const logger = createLogger({
    level,
    pretty: false,
    write: (line, entryLevel) => lines.push({ level: entryLevel, entry: JSON.parse(line) as Record<string, unknown> }),
  });
  return { logger, lines };
}

describe("redact", () => {
  it("mascara chaves sensíveis em qualquer profundidade", () => {
    const output = redact({
      user: { email: "a@b.com", password: "123", passwordHash: "hash" },
      headers: { authorization: "Bearer x", cookie: "fc_session=abc" },
      payment: { cardNumber: "4111", cvv: "123" },
      list: [{ accessToken: "t" }],
      document: "12345678901",
    });
    expect(output).toEqual({
      user: { email: "a@b.com", password: "[REDACTED]", passwordHash: "[REDACTED]" },
      headers: { authorization: "[REDACTED]", cookie: "[REDACTED]" },
      payment: { cardNumber: "[REDACTED]", cvv: "[REDACTED]" },
      list: [{ accessToken: "[REDACTED]" }],
      document: "[REDACTED]",
    });
  });

  it("serializa erros com nome, mensagem, código e causa", () => {
    const cause = Object.assign(new Error("root"), { code: "ECONNREFUSED" });
    const output = redact(new Error("falhou", { cause })) as Record<string, unknown>;
    expect(output).toMatchObject({ name: "Error", message: "falhou", cause: { message: "root", code: "ECONNREFUSED" } });
  });

  it("limita a profundidade para evitar estruturas gigantes", () => {
    let nested: Record<string, unknown> = { value: 1 };
    for (let i = 0; i < 20; i++) nested = { nested };
    expect(JSON.stringify(redact(nested))).toContain("[Truncated]");
  });
});

describe("createLogger", () => {
  it("emite JSON estruturado com bindings do child", () => {
    const { logger, lines } = captureLogger();
    logger.child({ requestId: "req-1" }).info("pedido.criado", { orderId: "o-1", token: "segredo" });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.entry).toMatchObject({
      level: "info",
      msg: "pedido.criado",
      service: "backend",
      requestId: "req-1",
      orderId: "o-1",
      token: "[REDACTED]",
    });
  });

  it("respeita o nível mínimo configurado", () => {
    const { logger, lines } = captureLogger("warn");
    logger.debug("a");
    logger.info("b");
    logger.warn("c");
    logger.error("d");
    expect(lines.map((line) => line.entry.msg)).toEqual(["c", "d"]);
  });

  it("não emite nada no nível silent", () => {
    const { logger, lines } = captureLogger("silent");
    logger.error("x");
    expect(lines).toHaveLength(0);
  });
});
