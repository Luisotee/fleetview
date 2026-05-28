import { AddBotCard, ConnectBotButton } from "@/components/fleet/add-bot";
import { BotCard } from "@/components/fleet/bot-card";
import { RefreshButton } from "@/components/fleet/refresh-button";
import { EmptyState, SectionTitle } from "@/components/primitives";
import { getFleetViews, summarize } from "@/lib/fleet";

// Always reflect live registry + health on load.
export const dynamic = "force-dynamic";

function FleetSummaryBar({ summary }: { summary: ReturnType<typeof summarize> }) {
  const items = [
    {
      label: "Bots",
      value: summary.total.toString(),
      sub: `${summary.healthy} healthy · ${summary.degraded} degraded · ${summary.down} down`,
    },
    { label: "Total users", value: summary.users.toLocaleString(), sub: "across all bots" },
    {
      label: "Total messages",
      value: summary.messages.toLocaleString(),
      sub: "lifetime · user + assistant",
    },
    { label: "KB documents", value: summary.docs.toLocaleString(), sub: "indexed" },
  ];
  return (
    <div className="card overflow-hidden">
      <div className="grid grid-cols-1 divide-y divide-[var(--line)] md:grid-cols-4 md:divide-x md:divide-y-0">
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
  );
}

export default async function FleetPage() {
  const views = await getFleetViews();
  const summary = summarize(views);

  return (
    <div className="mx-auto max-w-[1600px] px-8 pb-12 pt-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--fg-3)]">
            Fleet
          </div>
          <h1 className="text-[26px] font-semibold tracking-tight">Overview</h1>
          <p className="mt-1 text-[13px] text-[var(--fg-2)]">
            All bots, live. Health is point-in-time (Postgres + Redis).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <RefreshButton />
          <ConnectBotButton />
        </div>
      </div>

      <FleetSummaryBar summary={summary} />

      <div className="mt-8">
        <SectionTitle eyebrow="Bots">{views.length} connected</SectionTitle>

        {views.length === 0 ? (
          <div className="card">
            <EmptyState
              icon="fleet"
              title="No bots connected yet"
              hint="Connect a deployed WhatsApp/Telegram assistant to start monitoring it."
              action={<ConnectBotButton />}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {views.map((view) => (
              <BotCard key={view.bot.id} view={view} />
            ))}
            <AddBotCard />
          </div>
        )}
      </div>
    </div>
  );
}
