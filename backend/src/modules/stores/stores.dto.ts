import type { Prisma } from "@/generated/prisma/client";

export const storeSelect = {
  id: true,
  tenantId: true,
  name: true,
  slug: true,
  customDomain: true,
  status: true,
  description: true,
  logoUrl: true,
  bannerUrl: true,
  phone: true,
  whatsappNumber: true,
  email: true,
  timezone: true,
  currency: true,
  addressStreet: true,
  addressNumber: true,
  addressComplement: true,
  addressDistrict: true,
  addressCity: true,
  addressState: true,
  addressPostalCode: true,
  latitude: true,
  longitude: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.StoreSelect;

export type StoreRow = Prisma.StoreGetPayload<{ select: typeof storeSelect }>;

export function storeDto(store: StoreRow) {
  return {
    id: store.id,
    tenantId: store.tenantId,
    name: store.name,
    slug: store.slug,
    customDomain: store.customDomain,
    status: store.status,
    description: store.description,
    logoUrl: store.logoUrl,
    bannerUrl: store.bannerUrl,
    phone: store.phone,
    whatsappNumber: store.whatsappNumber,
    email: store.email,
    timezone: store.timezone,
    currency: store.currency,
    address: {
      street: store.addressStreet,
      number: store.addressNumber,
      complement: store.addressComplement,
      district: store.addressDistrict,
      city: store.addressCity,
      state: store.addressState,
      postalCode: store.addressPostalCode,
    },
    latitude: store.latitude?.toString() ?? null,
    longitude: store.longitude?.toString() ?? null,
    createdAt: store.createdAt.toISOString(),
    updatedAt: store.updatedAt.toISOString(),
  };
}

export type StoreDto = ReturnType<typeof storeDto>;

export const storeSummarySelect = { id: true, name: true, slug: true, status: true } as const satisfies Prisma.StoreSelect;

export function storeSummaryDto(store: Prisma.StoreGetPayload<{ select: typeof storeSummarySelect }>) {
  return { id: store.id, name: store.name, slug: store.slug, status: store.status };
}
