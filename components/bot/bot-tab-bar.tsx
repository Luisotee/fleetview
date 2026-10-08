"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { type TabDef } from "@/components/bot/tab-nav";
import { Icon } from "@/components/icon";

/**
 * Mobile bottom tab bar for bot detail (phones only — `md:hidden`). Mirrors the
 * desktop {@link TabNav} routing but pins to the viewport bottom above the home
 * indicator, the way the design's `MTabBar` does. Takes the same `TabDef[]` the
 * layout builds, so Connection only appears for Baileys bots.
 */
export function BotTabBar({ botId, tabs }: { botId: string; tabs: TabDef[] }) {
  const pathname = usePathname();
  const base = `/bots/${botId}`;

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 md:hidden"
      style={{
        background: "rgba(8,9,11,0.92)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        borderTop: "1px solid var(--line)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <div className="flex items-stretch" style={{ height: 56 }}>
        {tabs.map((t) => {
          const href = t.segment ? `${base}/${t.segment}` : base;
          const active = t.segment ? pathname?.startsWith(href) : pathname === base;
          return (
            <Link
              key={t.segment || "overview"}
              href={href}
              aria-current={active ? "page" : undefined}
              className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 transition-colors"
              style={{ color: active ? "var(--fg-0)" : "var(--fg-3)" }}
            >
              <Icon name={t.icon} size={20} />
              <span className="max-w-full truncate" style={{ fontSize: 10, fontWeight: active ? 600 : 500, letterSpacing: 0.2 }}>
                {t.shortLabel ?? t.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
