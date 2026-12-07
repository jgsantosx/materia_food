import { describe, expect, it } from "vitest";

import { GET as menuRoute } from "@/app/api/v1/public/stores/[slug]/menu/route";
import { GET as hoursGet, PUT as hoursPut } from "@/app/api/v1/stores/[storeId]/opening-hours/route";
import { GET as themeGet, PUT as themePut } from "@/app/api/v1/stores/[storeId]/theme/route";

import { call } from "../helpers/api";
import { memberWithRole, useApiTestEnvironment } from "../helpers/actors";
import { burgerWithBacon, CUSTOMER, Guest, openShop, type Shop } from "../helpers/shop";

useApiTestEnvironment();

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** Dia da semana de hoje no fuso padrão das lojas. */
function todayInSaoPaulo(): number {
  return WEEKDAY[new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(new Date())] ?? 0;
}

function putHours(shop: Shop, intervals: unknown[], cookie = shop.tenant.cookie) {
  return call(hoursPut, "PUT", "/x", { cookie, params: { storeId: shop.tenant.storeId }, body: { intervals } });
}

const ALWAYS_OPEN = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, opensAt: "00:00", closesAt: "24:00" }));

describe("gestão da loja: horários de funcionamento", () => {
  it("fora do horário o cardápio mostra fechada com a próxima abertura e o checkout recusa", async () => {
    const shop = await openShop("horarios");
    const closedDay = (todayInSaoPaulo() + 3) % 7; // daqui a 3 dias: com certeza fechada agora
    const saved = await putHours(shop, [{ dayOfWeek: closedDay, opensAt: "18:00", closesAt: "23:00" }]);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.data).toMatchObject({
      timezone: "America/Sao_Paulo",
      intervals: [{ dayOfWeek: closedDay, opensAt: "18:00", closesAt: "23:00" }],
      schedule: { configured: true, isOpenNow: false, nextOpening: { dayOfWeek: closedDay, opensAt: "18:00", daysAhead: 3 } },
    });

    const menu = await call(menuRoute, "GET", "/x", { params: { slug: shop.slug } });
    expect(menu.body.data.store).toMatchObject({ isAcceptingOrders: false, schedule: { isOpenNow: false } });
    expect(menu.body.data.store.closedMessage).toMatch(/^A loja está fechada agora\. Abre (na|no) .+ às 18:00\.$/);
    expect(menu.body.data.store.openingHours).toEqual([{ dayOfWeek: closedDay, opensAt: "18:00", closesAt: "23:00" }]);

    const guest = new Guest(shop.slug, "198.51.100.101");
    await guest.add({ productId: shop.soda, quantity: 2 });
    await guest.add(burgerWithBacon(shop));
    const preview = await guest.preview({ fulfillmentType: "PICKUP", paymentMethod: "CASH" });
    expect(preview.body.data.canPlaceOrder).toBe(false);
    expect(preview.body.data.issues[0]).toMatchObject({ code: "STORE_CLOSED", message: menu.body.data.store.closedMessage });
    const order = await guest.checkout({ fulfillmentType: "PICKUP", paymentMethod: "CASH", customer: CUSTOMER, expectedTotal: preview.body.data.total });
    expect(order.status).toBe(422);
    expect(order.body.error.code).toBe("STORE_CLOSED");

    // Aberta 24 h: volta a vender. Lista vazia = sem restrição.
    expect((await putHours(shop, ALWAYS_OPEN)).body.data.schedule).toMatchObject({ isOpenNow: true, closesAt: null });
    expect((await call(menuRoute, "GET", "/x", { params: { slug: shop.slug } })).body.data.store).toMatchObject({ isAcceptingOrders: true, closedMessage: null });
    expect((await putHours(shop, [])).body.data.schedule).toEqual({ configured: false, isOpenNow: true, closesAt: null, nextOpening: null });
  });

  it("valida a grade: sobreposição, horário igual, formato; só quem gerencia a loja altera", async () => {
    const shop = await openShop("horarios-regras");
    const overlap = await putHours(shop, [
      { dayOfWeek: 1, opensAt: "11:00", closesAt: "15:00" },
      { dayOfWeek: 1, opensAt: "14:00", closesAt: "18:00" },
    ]);
    expect(overlap.status).toBe(422);
    expect(overlap.body.error.code).toBe("OPENING_HOURS_INVALID");
    // Sábado 22h–03h invade o domingo 01h.
    const overnight = await putHours(shop, [
      { dayOfWeek: 6, opensAt: "22:00", closesAt: "03:00" },
      { dayOfWeek: 0, opensAt: "01:00", closesAt: "05:00" },
    ]);
    expect(overnight.status).toBe(422);
    expect((await putHours(shop, [{ dayOfWeek: 2, opensAt: "18:00", closesAt: "18:00" }])).status).toBe(400);
    expect((await putHours(shop, [{ dayOfWeek: 2, opensAt: "18h", closesAt: "22:00" }])).status).toBe(400);

    const ok = await putHours(shop, [
      { dayOfWeek: 5, opensAt: "11:00", closesAt: "15:00" },
      { dayOfWeek: 5, opensAt: "18:00", closesAt: "02:00" },
    ]);
    expect(ok.status).toBe(200);
    expect(ok.body.data.intervals).toEqual([
      { dayOfWeek: 5, opensAt: "11:00", closesAt: "15:00" },
      { dayOfWeek: 5, opensAt: "18:00", closesAt: "02:00" },
    ]);

    const attendant = await memberWithRole(shop.tenant.tenantId, "ATTENDANT", shop.tenant.storeId);
    expect((await call(hoursGet, "GET", "/x", { cookie: attendant.cookie, params: { storeId: shop.tenant.storeId } })).status).toBe(200);
    expect((await putHours(shop, [], attendant.cookie)).status).toBe(403);
    const other = await openShop("horarios-outra");
    expect((await call(hoursGet, "GET", "/x", { cookie: other.tenant.cookie, params: { storeId: shop.tenant.storeId } })).status).toBe(404);
  });
});

describe("gestão da loja: tema da loja virtual", () => {
  it("salva cores validadas, deriva hover e cor do texto; o cardápio público recebe o tema", async () => {
    const shop = await openShop("tema");
    const auth = { cookie: shop.tenant.cookie, params: { storeId: shop.tenant.storeId } };
    expect((await call(themeGet, "GET", "/x", auth)).body.data).toMatchObject({ primaryColor: null, backgroundColor: null, cornerStyle: "rounded", radius: "1.25rem" });

    const saved = await call(themePut, "PUT", "/x", { ...auth, body: { primaryColor: "#1d4ed8", backgroundColor: "#F8FAFC", cornerStyle: "square" } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.data).toEqual({
      primaryColor: "#1D4ED8",
      backgroundColor: "#F8FAFC",
      cornerStyle: "square",
      primaryHoverColor: "#1A46C2",
      primaryForegroundColor: "#FFFFFF",
      radius: "0.25rem",
    });
    const menu = await call(menuRoute, "GET", "/x", { params: { slug: shop.slug } });
    expect(menu.body.data.store.theme).toEqual(saved.body.data);
  });

  it("recusa fundo escuro, CSS livre e quem não gerencia a loja", async () => {
    const shop = await openShop("tema-regras");
    const put = (body: unknown, cookie = shop.tenant.cookie) => call(themePut, "PUT", "/x", { cookie, params: { storeId: shop.tenant.storeId }, body });
    const dark = await put({ primaryColor: null, backgroundColor: "#111827", cornerStyle: "rounded" });
    expect(dark.status).toBe(400);
    expect(JSON.stringify(dark.body.error.details)).toContain("fundo escuro demais");
    expect((await put({ primaryColor: "red;}body{display:none", backgroundColor: null, cornerStyle: "rounded" })).status).toBe(400);
    expect((await put({ primaryColor: "#123456", backgroundColor: null, cornerStyle: "circle" })).status).toBe(400);
    const kitchen = await memberWithRole(shop.tenant.tenantId, "KITCHEN", shop.tenant.storeId);
    expect((await put({ primaryColor: "#123456", backgroundColor: null, cornerStyle: "rounded" }, kitchen.cookie)).status).toBe(403);
  });
});
