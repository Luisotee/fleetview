"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Icon } from "@/components/icon";

export type TabDef = { segment: string; label: string; icon: string; shortLabel?: string };

/** Underlined tab bar; each tab is a route under /bots/[botId]. */
export function TabNav({ botId, tabs }: { botId: string; tabs: TabDef[] }) {
  const pathname = usePathname();
  const base = `/bots/${botId}`;

  return (
    <div className="flex items-center gap-1" role="tablist">
      {tabs.map((t) => {
        const href = t.segment ? `${base}/${t.segment}` : base;
        const active = t.segment ? pathname?.startsWith(href) : pathname === base;
        return (
          <Link
            key={t.segment || "overview"}
            href={href}
            role="tab"
            aria-selected={active}
            className="relative px-3 py-2 text-[13px] font-medium transition-colors"
            style={{ color: active ? "var(--fg-0)" : "var(--fg-2)" }}
          >
            <span className="inline-flex items-center gap-2">
              <Icon name={t.icon} size={14} />
              {t.label}
            </span>
            {active && (
              <span
                className="tab-underline absolute inset-x-2 -bottom-px h-px"
                style={{ background: "var(--fg-0)" }}
              />
            )}
          </Link>
        );
      })}
    </div>
  );
}
