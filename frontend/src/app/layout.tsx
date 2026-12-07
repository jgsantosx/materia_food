import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { BRAND_THEME_COLOR } from "@/styles/brand";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Food Commerce", template: "%s · Food Commerce" },
  description: "Plataforma de pedidos online para estabelecimentos de alimentação.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: BRAND_THEME_COLOR,
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh bg-background text-foreground antialiased">{children}</body>
    </html>
  );
}
