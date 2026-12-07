import { describe, expect, it } from "vitest";

import type { OrderStatus } from "@/generated/prisma/enums";
import type { PermissionKey } from "@/modules/access/permissions";
import { allowedStaffTransitions, checkStaffTransition, CUSTOMER_CANCELABLE, TERMINAL_STATUSES } from "@/modules/orders/order-state";

const ALL: OrderStatus[] = ["PENDING_PAYMENT", "PAYMENT_FAILED", "PLACED", "CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELED", "REJECTED"];
const perms = (...keys: PermissionKey[]) => new Set<PermissionKey>(keys);

describe("máquina de estados do pedido", () => {
  it("caminho da entrega e da retirada, cada etapa com a permissão certa", () => {
    expect(checkStaffTransition("PLACED", "CONFIRMED", "DELIVERY")).toEqual({ ok: true, permission: "orders.accept" });
    expect(checkStaffTransition("CONFIRMED", "PREPARING", "DELIVERY")).toEqual({ ok: true, permission: "orders.prepare" });
    expect(checkStaffTransition("PREPARING", "READY", "DELIVERY")).toEqual({ ok: true, permission: "orders.prepare" });
    expect(checkStaffTransition("READY", "OUT_FOR_DELIVERY", "DELIVERY")).toEqual({ ok: true, permission: "orders.dispatch" });
    expect(checkStaffTransition("OUT_FOR_DELIVERY", "DELIVERED", "DELIVERY")).toEqual({ ok: true, permission: "orders.dispatch" });
    expect(checkStaffTransition("READY", "DELIVERED", "PICKUP")).toEqual({ ok: true, permission: "orders.dispatch" });
  });

  it("modalidade decide o fim: retirada não sai para entrega; entrega não é concluída sem sair", () => {
    expect(checkStaffTransition("READY", "OUT_FOR_DELIVERY", "PICKUP").ok).toBe(false);
    expect(checkStaffTransition("READY", "DELIVERED", "DELIVERY").ok).toBe(false);
  });

  it("não pula etapas, não volta e não sai de estado terminal", () => {
    expect(checkStaffTransition("PLACED", "DELIVERED", "PICKUP").ok).toBe(false);
    expect(checkStaffTransition("PLACED", "PREPARING", "DELIVERY").ok).toBe(false);
    expect(checkStaffTransition("READY", "PREPARING", "DELIVERY").ok).toBe(false);
    for (const terminal of TERMINAL_STATUSES) {
      for (const to of ALL) expect(checkStaffTransition(terminal, to, "DELIVERY").ok).toBe(false);
    }
  });

  it("recusar só antes do aceite; cancelar de qualquer estado não terminal", () => {
    expect(checkStaffTransition("PLACED", "REJECTED", "DELIVERY")).toEqual({ ok: true, permission: "orders.accept" });
    expect(checkStaffTransition("CONFIRMED", "REJECTED", "DELIVERY").ok).toBe(false);
    for (const from of ALL.filter((status) => !TERMINAL_STATUSES.has(status))) {
      expect(checkStaffTransition(from, "CANCELED", "DELIVERY")).toEqual({ ok: true, permission: "orders.cancel" });
    }
  });

  it("botões por papel: cozinha só prepara; entregador só despacha; atendente faz tudo", () => {
    const kitchen = perms("orders.read", "orders.prepare");
    expect(allowedStaffTransitions("PLACED", "DELIVERY", kitchen)).toEqual([]);
    expect(allowedStaffTransitions("CONFIRMED", "DELIVERY", kitchen)).toEqual(["PREPARING"]);
    const courier = perms("orders.read", "orders.dispatch");
    expect(allowedStaffTransitions("READY", "DELIVERY", courier)).toEqual(["OUT_FOR_DELIVERY"]);
    expect(allowedStaffTransitions("READY", "PICKUP", courier)).toEqual(["DELIVERED"]);
    const attendant = perms("orders.read", "orders.accept", "orders.prepare", "orders.dispatch", "orders.cancel");
    expect(allowedStaffTransitions("PLACED", "DELIVERY", attendant).sort()).toEqual(["CANCELED", "CONFIRMED", "REJECTED"]);
  });

  it("cliente só cancela antes de a loja aceitar", () => {
    expect([...CUSTOMER_CANCELABLE].sort()).toEqual(["PENDING_PAYMENT", "PLACED"]);
  });
});
