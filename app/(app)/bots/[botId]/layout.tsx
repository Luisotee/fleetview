import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { BotContact } from "@/components/bot/bot-contact";
import { BotTabBar } from "@/components/bot/bot-tab-bar";
import { MobileBotBar } from "@/components/bot/mobile-bot-bar";
import { TabNav, type TabDef } from "@/components/bot/tab-nav";
import { BotAvatar, ChannelPill, StatusBadge, type Status } from "@/components/primitives";
import { getHealth, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";
import { hasBaileys } from "@/lib/bots-shared";

export const dynamic = "force-dynamic";

/**
 * Live health badge, streamed via <Suspense> so the layout shell + tab content paint
 * immediately instead of blocking on the health check (up to 8s on a slow/cold bot).
 * Server-only: the bot connection/key is resolved here and never reaches the client.
 */
async function LiveStatusBadge({ botId, compact = false }: { botId: string; compact?: boolean }) {
  const conn = await getAuthorizedConnection(botId);
  let status: Status = "down";
  if (conn) {
    const health = await tryBot(() => getHealth(conn));
    if (health.ok) status = health.data.status;
  }
  const c = await getTranslations("Common");
  return <StatusBadge status={status} label={c(`status.${status}`)} compact={compact} />;
}

export default async function BotLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ botId: string }>;
}) {
  const { botId } = await params;
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const [t, c] = await Promise.all([getTranslations("BotTabs"), getTranslations("Common")]);

  const tabs: TabDef[] = [
    { segment: "", label: t("overview"), icon: "activity", shortLabel: t("overview") },
    ...(hasBaileys(bot)
      ? [{ segment: "connection", label: t("connection"), icon: "whatsapp", shortLabel: t("connectionShort") }]
      : []),
    { segment: "conversations", label: t("conversations"), icon: "message", shortLabel: t("conversationsShort") },
    { segment: "broadcasts", label: t("broadcasts"), icon: "send", shortLabel: t("broadcastsShort") },
    { segment: "scheduled-sends", label: t("scheduledSends"), icon: "clock", shortLabel: t("scheduledSendsShort") },
    { segment: "bug-reports", label: t("bugReports"), icon: "bug", shortLabel: t("bugReportsShort") },
    { segment: "knowledge", label: t("knowledge"), icon: "fileText", shortLabel: t("knowledgeShort") },
    { segment: "prompt", label: t("prompt"), icon: "command", shortLabel: t("prompt") },
    { segment: "settings", label: t("settings"), icon: "settings", shortLabel: t("settings") },
  ];

  return (
    // min-h-full (not h-full): fills the viewport on short pages, but grows to content
    // height on long ones so the sticky desktop tab rail / mobile app bar pin across the
    // full scroll instead of releasing once the column's box scrolls past.
    <div className="flex min-h-full flex-col">
      {/* Phones: compact app bar with back chevron. Desktop chrome is hidden below. */}
      <MobileBotBar
        bot={bot}
        statusSlot={
          <Suspense fallback={<StatusBadge status="processing" label={c("status.checking")} compact />}>
            <LiveStatusBadge botId={bot.id} compact />
          </Suspense>
        }
      />

      {/* Desktop: big header (scrolls away). Hidden on phones. */}
      <div className="hidden px-6 pb-0 pt-5 md:block">
        <div className="flex items-start gap-4">
          <BotAvatar name={bot.name} color={bot.avatarColor} size={48} ring />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-[22px] font-semibold tracking-tight">{bot.name}</h1>
              <Suspense fallback={<StatusBadge status="processing" label={c("status.checking")} />}>
                <LiveStatusBadge botId={bot.id} />
              </Suspense>
            </div>
            {bot.description && (
              <div className="mt-1 max-w-2xl text-[13px] text-[var(--fg-2)]">{bot.description}</div>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {bot.channels.map((ch) => (
                <ChannelPill key={ch} channel={ch} />
              ))}
              <span className="font-mono text-[11.5px] text-[var(--fg-3)]">{bot.baseUrl}</span>
            </div>
          </div>
          {/* Public "Chat with the bot" links; streams in, and shows nothing if the bot can't say. */}
          <div className="ml-auto">
            <Suspense fallback={null}>
              <BotContact botId={bot.id} />
            </Suspense>
          </div>
        </div>
      </div>

      {/* Desktop: sticky tab rail. Must be a direct child of the full-height column so
          `position: sticky` pins across the whole scroll — a too-short wrapper (e.g. one
          that holds only the header + rail) would release it past the header. Hidden on phones. */}
      <div
        className="hairline-b sticky top-0 z-10 hidden px-6 pt-4 md:block"
        style={{ background: "rgba(8,9,11,0.85)", backdropFilter: "blur(10px)" }}
      >
        <TabNav botId={bot.id} tabs={tabs} />
      </div>

      <div>{children}</div>

      {/* Phones: bottom tab bar (pinned). Hidden on desktop. */}
      <BotTabBar botId={bot.id} tabs={tabs} />
    </div>
  );
}
