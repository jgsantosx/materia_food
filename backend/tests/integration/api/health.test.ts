import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";

import { GET as liveness } from "@/app/api/v1/health/route";
import { GET as readiness } from "@/app/api/v1/health/ready/route";
import { disconnectPrisma } from "@/shared/database/prisma";

/** Route Handlers reais (wrapper + service + Prisma) contra o PostgreSQL de teste. */

const context = { params: Promise.resolve({}) };

afterAll(async () => {
  await disconnectPrisma();
});

describe("GET /api/v1/health", () => {
  it("responde liveness", async () => {
    const response = await liveness(new NextRequest("http://localhost/api/v1/health"), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { status: "ok" } });
  });
});

describe("GET /api/v1/health/ready", () => {
  it("verifica o banco de verdade e informa Redis desabilitado (REDIS_URL vazio)", async () => {
    const response = await readiness(new NextRequest("http://localhost/api/v1/health/ready"), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(await response.json()).toMatchObject({
      data: { status: "ok", checks: { database: { status: "up" }, redis: { status: "disabled" } } },
    });
  });
});
