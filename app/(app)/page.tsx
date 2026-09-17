import { getFormatter, getTranslations } from "next-intl/server";

import { AddBotCard, ConnectBotButton } from "@/components/fleet/add-bot";
import { BotCard } from "@/components/fleet/bot-card";
import { RefreshButton } from "@/components/fleet/refresh-button";
import { EmptyState, SectionTitle } from "@/components/primitives";
import { getCurrentUserOrNull } from "@/lib/current-user";
import { getFleetViews, summarize } from "@/lib/fleet";

// Always reflect live registry + health on load.
export const dynamic = "force-dynamic";

type SummaryItem = { label: string; value: string; sub: string };

function FleetSummaryBar({ items }: { items: SummaryItem[] }) {
  return (
    <>
      {/* Phones: 2×2 tile grid (gapped tiles; `divide` doesn't render cleanly on a 2-col grid). */}
      <div className="grid grid-cols-2 gap-2 md:hidden">
        {items.map((it) => (
          <div key={it.label} className="card px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
              {it.label}
            </div>
            <div className="mt-1 font-mono text-[22px] font-semibold tracking-tight tabular-nums">
              {it.value}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-[var(--fg-2)]">{it.sub}</div>
          </div>
        ))}
      </div>

      {/* Desktop: single card with vertical dividers. */}
      <div className="card hidden overflow-hidden md:block">
        <div className="grid grid-cols-4 divide-x divide-[var(--line)]">
          {items.map((it) => (
            <div key={it.label} className="px-5 py-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                {it.label}
              </div>
              <div className="mt-1.5 font-mono text-[26px] font-semibold tracking-tight tabular-nums">
                {it.value}
              </div>
              <div className="mt-1 text-[12px] text-[var(--fg-2)]">{it.sub}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

export default async function FleetPage() {
  const [views, me, t, ts, f] = await Promise.all([
    getFleetViews(),
    getCurrentUserOrNull(),
    getTranslations("Fleet"),
    getTranslations("FleetSummary"),
    getFormatter(),
  ]);
  const summary = summarize(views);
  // Members only see bots granted to them and can't change the registry (lib/access.ts).
  const isAdmin = me?.role === "admin";

  const items: SummaryItem[] = [
    {
      label: ts("bots"),
      value: f.number(summary.total),
      sub: ts("health", { healthy: summary.healthy, degraded: summary.degraded, down: summary.down }),
    },
    { label: ts("totalUsers"), value: f.number(summary.users), sub: ts("acrossAllBots") },
    { label: ts("totalMessages"), value: f.number(summary.messages), sub: ts("messagesSub") },
    { label: ts("kbDocuments"), value: f.number(summary.docs), sub: ts("indexed") },
  ];

  return (
    <div className="mx-auto max-w-[1600px] px-4 pb-12 pt-6 md:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--fg-3)]">
            {t("eyebrow")}
          </div>
          <h1 className="text-[26px] font-semibold tracking-tight">{t("title")}</h1>
          <p className="mt-1 text-[13px] text-[var(--fg-2)]">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <RefreshButton />
          {isAdmin && <ConnectBotButton />}
        </div>
      </div>

      <FleetSummaryBar items={items} />

      <div className="mt-8">
        <SectionTitle eyebrow={t("bots")}>{t("connected", { count: views.length })}</SectionTitle>

        {views.length === 0 ? (
          <div className="card">
            <EmptyState
              icon="fleet"
              title={isAdmin ? t("emptyTitle") : t("emptyMemberTitle")}
              hint={isAdmin ? t("emptyHint") : t("emptyMemberHint")}
              action={isAdmin ? <ConnectBotButton /> : undefined}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {views.map((view, i) => (
              <BotCard key={view.bot.id} view={view} index={i} />
            ))}
            {isAdmin && <AddBotCard index={views.length} />}
          </div>
        )}
      </div>
    </div>
  );
}
