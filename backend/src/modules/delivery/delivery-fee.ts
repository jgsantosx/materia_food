import { Prisma } from "@/generated/prisma/client";
import type { DeliveryFeeMode } from "@/generated/prisma/enums";

/**
 * Taxa de entrega — funções PURAS (docs/ARCHITECTURE.md §12).
 *
 *  • Modo NEIGHBORHOOD: o bairro do endereço (normalizado: minúsculas, sem
 *    acento, espaços simples) precisa estar numa zona ativa; se a zona tiver
 *    cidade, ela também precisa bater.
 *  • Modo DISTANCE: distância em linha reta (haversine) da loja até as
 *    coordenadas do endereço; vale a zona de MENOR raio que cobre a distância.
 *    Sem coordenadas do endereço (o navegador as fornece) não há como calcular.
 *  • Frete grátis quando o subtotal alcança `freeDeliveryFrom` da zona.
 */

type Decimal = Prisma.Decimal;

export function normalizePlaceName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export interface ZoneCandidate {
  id: string;
  name: string;
  type: "NEIGHBORHOOD" | "RADIUS";
  neighborhoods: readonly string[];
  city: string | null;
  maxDistanceKm: Decimal | null;
  fee: Decimal;
  minimumOrderAmount: Decimal | null;
  freeDeliveryFrom: Decimal | null;
  estimatedMinMinutes: number;
  estimatedMaxMinutes: number;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface DeliveryAddressInput {
  district: string;
  city: string;
  coordinates: Coordinates | null;
}

export type ZoneMatch =
  | { ok: true; zone: ZoneCandidate; distanceKm: number | null }
  | { ok: false; code: "OUT_OF_DELIVERY_AREA" | "LOCATION_REQUIRED"; message: string };

const EARTH_RADIUS_KM = 6371.0088;

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

const OUT_OF_AREA = { ok: false, code: "OUT_OF_DELIVERY_AREA", message: "A loja não entrega neste endereço." } as const;

export function findDeliveryZone(
  mode: DeliveryFeeMode,
  zones: readonly ZoneCandidate[],
  address: DeliveryAddressInput,
  storeLocation: Coordinates | null,
): ZoneMatch {
  if (mode === "NEIGHBORHOOD") {
    const district = normalizePlaceName(address.district);
    const city = normalizePlaceName(address.city);
    const zone = zones.find(
      (candidate) =>
        candidate.type === "NEIGHBORHOOD" &&
        (candidate.city === null || normalizePlaceName(candidate.city) === city) &&
        candidate.neighborhoods.some((name) => normalizePlaceName(name) === district),
    );
    return zone ? { ok: true, zone, distanceKm: null } : OUT_OF_AREA;
  }

  if (!storeLocation) return OUT_OF_AREA; // loja sem coordenadas: não há como medir (o painel avisa)
  if (!address.coordinates) {
    return { ok: false, code: "LOCATION_REQUIRED", message: "Compartilhe sua localização para calcularmos a entrega." };
  }
  const distanceKm = haversineKm(storeLocation, address.coordinates);
  const zone = zones
    .filter((candidate) => candidate.type === "RADIUS" && candidate.maxDistanceKm !== null && distanceKm <= candidate.maxDistanceKm.toNumber())
    .sort((a, b) => (a.maxDistanceKm?.toNumber() ?? 0) - (b.maxDistanceKm?.toNumber() ?? 0))[0];
  return zone ? { ok: true, zone, distanceKm: Math.round(distanceKm * 1000) / 1000 } : OUT_OF_AREA;
}

export function deliveryFeeFor(zone: Pick<ZoneCandidate, "fee" | "freeDeliveryFrom">, subtotal: Decimal): Decimal {
  if (zone.freeDeliveryFrom !== null && subtotal.greaterThanOrEqualTo(zone.freeDeliveryFrom)) return new Prisma.Decimal(0);
  return zone.fee;
}
