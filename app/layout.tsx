import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";

import { Toaster } from "@/components/ui/sonner";

import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "FleetView — AI bot control plane",
  description: "Internal dashboard for managing a fleet of deployed chat-agent bots.",
};

// Dark theme colour + cover the safe areas (iOS notch / home indicator) so the
// mobile chrome can pad against env(safe-area-inset-*). Server-only export.
export const viewport: Viewport = {
  themeColor: "#08090b",
  viewportFit: "cover",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Thin shell only: fonts, providers, toasts. The authenticated chrome (TopBar)
  // and the session gate live in app/(app)/layout.tsx; public auth screens render
  // under app/(auth)/layout.tsx. Both groups render inside this <body>.
  const locale = await getLocale();
  return (
    <html lang={locale} className={`${inter.variable} ${jetbrains.variable} dark h-full`}>
      <body className="h-full antialiased">
        <NextIntlClientProvider>
          {children}
          <Toaster position="top-right" theme="dark" />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
