import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { deliveryFeeFor, findDeliveryZone, haversineKm, normalizePlaceName, type ZoneCandidate } from "@/modules/delivery/delivery-fee";

const d = (value: string) => new Prisma.Decimal(value);

function zone(overrides: Partial<ZoneCandidate>): ZoneCandidate {
  return {
    id: "z",
    name: "Zona",
    type: "NEIGHBORHOOD",
    neighborhoods: [],
    city: null,
    maxDistanceKm: null,
    fee: d("7.00"),
    minimumOrderAmount: null,
    freeDeliveryFrom: null,
    estimatedMinMinutes: 30,
    estimatedMaxMinutes: 45,
    ...overrides,
  };
}

// Praça Mauá → Cristo Redentor ≈ 6,4 km em linha reta.
const STORE = { latitude: -22.8969, longitude: -43.1802 };
const FAR = { latitude: -22.9519, longitude: -43.2105 };

describe("taxa de entrega", () => {
  it("normaliza nomes de lugar: acento, caixa e espaços", () => {
    expect(normalizePlaceName("  São   Cristóvão ")).toBe("sao cristovao");
    expect(normalizePlaceName("JACAREPAGUÁ")).toBe("jacarepagua");
  });

  it("por bairro: casa sem acento/caixa e respeita a cidade da zona", () => {
    const sul = zone({ id: "sul", neighborhoods: ["Laranjeiras", "São Cristóvão"], city: "Rio de Janeiro" });
    const niteroi = zone({ id: "niteroi", neighborhoods: ["Centro"], city: "Niterói" });
    const qualquer = zone({ id: "qualquer", neighborhoods: ["Centro"], city: null });
    const zones = [sul, niteroi, qualquer];
    const at = (district: string, city: string) => findDeliveryZone("NEIGHBORHOOD", zones, { district, city, coordinates: null }, null);

    expect(at("sao cristovao", "rio de janeiro")).toMatchObject({ ok: true, zone: { id: "sul" } });
    expect(at("Laranjeiras", "Niterói")).toMatchObject({ ok: false, code: "OUT_OF_DELIVERY_AREA" });
    expect(at("Centro", "niteroi")).toMatchObject({ ok: true, zone: { id: "niteroi" } });
    expect(at("Centro", "Petrópolis")).toMatchObject({ ok: true, zone: { id: "qualquer" } });
    expect(at("Barra da Tijuca", "Rio de Janeiro")).toMatchObject({ ok: false, code: "OUT_OF_DELIVERY_AREA" });
  });

  it("por raio: menor faixa que cobre; sem localização do cliente pede a localização", () => {
    const perto = zone({ id: "5km", type: "RADIUS", maxDistanceKm: d("5"), fee: d("5.00") });
    const medio = zone({ id: "10km", type: "RADIUS", maxDistanceKm: d("10"), fee: d("9.00") });
    const longe = zone({ id: "20km", type: "RADIUS", maxDistanceKm: d("20"), fee: d("15.00") });
    const zones = [longe, medio, perto];

    const match = findDeliveryZone("DISTANCE", zones, { district: "", city: "", coordinates: FAR }, STORE);
    expect(match).toMatchObject({ ok: true, zone: { id: "10km" } });
    if (match.ok) expect(match.distanceKm).toBeCloseTo(haversineKm(STORE, FAR), 3);

    expect(findDeliveryZone("DISTANCE", zones, { district: "", city: "", coordinates: null }, STORE)).toMatchObject({ ok: false, code: "LOCATION_REQUIRED" });
    expect(findDeliveryZone("DISTANCE", [perto], { district: "", city: "", coordinates: FAR }, STORE)).toMatchObject({ ok: false, code: "OUT_OF_DELIVERY_AREA" });
    // Loja sem coordenadas: não há como medir.
    expect(findDeliveryZone("DISTANCE", zones, { district: "", city: "", coordinates: FAR }, null)).toMatchObject({ ok: false, code: "OUT_OF_DELIVERY_AREA" });
  });

  it("haversine confere com uma distância conhecida", () => {
    expect(haversineKm(STORE, FAR)).toBeGreaterThan(6);
    expect(haversineKm(STORE, FAR)).toBeLessThan(7);
    expect(haversineKm(STORE, STORE)).toBe(0);
  });

  it("frete grátis a partir do valor da zona (inclusive)", () => {
    const z = zone({ fee: d("7.00"), freeDeliveryFrom: d("150.00") });
    expect(deliveryFeeFor(z, d("149.99")).toFixed(2)).toBe("7.00");
    expect(deliveryFeeFor(z, d("150.00")).toFixed(2)).toBe("0.00");
    expect(deliveryFeeFor(zone({ fee: d("7.00") }), d("9999.00")).toFixed(2)).toBe("7.00");
  });
});
