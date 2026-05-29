import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";

import { TopBar } from "@/components/top-bar";
import { Toaster } from "@/components/ui/sonner";
import { getCurrentUser } from "@/lib/current-user";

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
  const [user, locale] = await Promise.all([getCurrentUser(), getLocale()]);
  return (
    <html lang={locale} className={`${inter.variable} ${jetbrains.variable} dark h-full`}>
      <body className="h-full antialiased">
        <NextIntlClientProvider>
          <div className="ambient-bg flex h-full w-full flex-col">
            <TopBar user={{ name: user.name, email: user.email, role: user.role }} />
            <main className="scroll min-h-0 flex-1 overflow-y-auto">{children}</main>
          </div>
          <Toaster position="top-right" theme="dark" />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
