import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/icon";
import { BotAvatar } from "@/components/primitives";
import type { Bot } from "@/lib/bots-shared";

/**
 * Compact mobile app bar for bot detail (phones only — `md:hidden`). Replaces
 * the desktop top bar + big header on phones: a back chevron to the fleet, the
 * bot's identity, and its live status. Sticky so it stays in view while the body
 * scrolls (the design's `MAppBar`). Pads against the iOS notch via safe-area.
 * `statusSlot` is the live status badge, streamed via <Suspense> from the layout.
 */
export async function MobileBotBar({ bot, statusSlot }: { bot: Bot; statusSlot?: ReactNode }) {
  const t = await getTranslations("BotTabs");
  return (
    <div
      className="sticky top-0 z-30 md:hidden"
      style={{
        background: "rgba(8,9,11,0.85)",
        backdropFilter: "blur(10px)",
        WebkitBackdropFilter: "blur(10px)",
        borderBottom: "1px solid var(--line)",
        paddingTop: "env(safe-area-inset-top)",
      }}
    >
      <div className="flex items-center gap-2 px-3" style={{ height: 52 }}>
        <Link
          href="/"
          aria-label={t("backToFleet")}
          className="flex shrink-0 items-center justify-center rounded-[10px] transition-colors"
          style={{
            width: 36,
            height: 36,
            background: "rgba(255,255,255,0.04)",
            border: "1px solid var(--line)",
            color: "var(--fg-1)",
          }}
        >
          <Icon name="chevronLeft" size={18} />
        </Link>
        <BotAvatar name={bot.name} color={bot.avatarColor} size={28} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold tracking-tight">{bot.name}</div>
          {bot.description && (
            <div className="-mt-0.5 truncate text-[11.5px] text-[var(--fg-3)]">{bot.description}</div>
          )}
        </div>
        <div className="shrink-0">{statusSlot}</div>
      </div>
    </div>
  );
}
