import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ApiErrorCard } from "@/components/bot/api-error";
import { BotAdminActions } from "@/components/bot/bot-admin-actions";
import { Icon } from "@/components/icon";
import {
  Badge,
  BotAvatar,
  ChannelPill,
  KPI,
  STATUS_META,
  StatusBadge,
  type Status,
} from "@/components/primitives";
import { getHealth, getOverview, tryBot, type DepState } from "@/lib/bot-api";
import { getBot, getBotConnection } from "@/lib/registry";

export const dynamic = "force-dynamic";

/** Compact number for the phone KPI tiles (full numbers overflow ~104px cells). */
function abbrev(n: number): string {
  if (n < 1000) return n.toLocaleString();
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** Phone-only KPI tile — denser than the desktop {@link KPI} card. */
function MiniTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card px-3 py-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">{label}</div>
      <div className="mt-0.5 font-mono text-[18px] font-semibold tabular-nums tracking-tight">{value}</div>
      <div className="mt-0.5 truncate text-[10px] text-[var(--fg-3)]">{sub}</div>
    </div>
  );
}

function DepRow({ name, state, hint }: { name: string; state: DepState; hint: string }) {
  const ok = state === "ok";
  const m = ok ? STATUS_META.healthy : STATUS_META.down;
  return (
    <div className="hairline-b flex items-center justify-between px-5 py-4 last:border-b-0">
      <div className="flex min-w-0 items-center gap-3">
        <div
          className="shrink-0 rounded-md p-2"
          style={{
            background: ok ? "rgba(52,211,153,0.10)" : "rgba(239,107,107,0.10)",
            border: `1px solid ${ok ? "rgba(52,211,153,0.20)" : "rgba(239,107,107,0.25)"}`,
          }}
        >
          <Icon name="database" size={16} className={ok ? "text-emerald-300" : "text-rose-300"} />
        </div>
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold tracking-tight">{name}</div>
          <div className="mt-0.5 text-[11.5px] text-[var(--fg-3)]">{hint}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        <span
          className={`font-mono text-[11px] font-semibold uppercase tracking-wider ${ok ? "text-emerald-300" : "text-rose-300"}`}
        >
          {ok ? "OK" : "FAILING"}
        </span>
        <span className={`dot ${m.dot}`} />
      </div>
    </div>
  );
}

function RegistryRow({
  label,
  value,
  mono,
  small,
}: {
  label: string;
  value: ReactNode;
  mono?: boolean;
  small?: boolean;
}) {
  return (
    <div className="hairline-b flex items-start justify-between gap-3 py-2 last:border-b-0">
      <div className="shrink-0 pt-0.5 text-[12px] text-[var(--fg-2)]">{label}</div>
      <div
        className={`min-w-0 truncate text-right text-[var(--fg-0)] ${mono ? "font-mono" : ""} ${small ? "text-[11.5px]" : "text-[12.5px]"}`}
      >
        {value}
      </div>
    </div>
  );
}

export default async function OverviewPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getBot(botId);
  if (!bot) notFound();

  const conn = await getBotConnection(botId);
  const [health, overview] = conn
    ? await Promise.all([tryBot(() => getHealth(conn)), tryBot(() => getOverview(conn))])
    : [null, null];

  const checks = health?.ok ? health.data.checks : null;
  const failing = checks
    ? (["postgres", "redis"] as const).filter((k) => checks[k] !== "ok")
    : ["postgres", "redis"];
  const status: Status = health?.ok ? health.data.status : "down";

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      {/* Phones: identity hero — desktop renders this in the bot layout header. */}
      <div className="mb-5 flex items-start gap-3 md:hidden">
        <BotAvatar name={bot.name} color={bot.avatarColor} size={56} ring />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight">{bot.name}</h1>
            <StatusBadge status={status} />
          </div>
          {bot.description && (
            <div className="mt-1 text-[12.5px] leading-snug text-[var(--fg-2)]">{bot.description}</div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {bot.channels.map((c) => (
              <ChannelPill key={c} channel={c} />
            ))}
          </div>
        </div>
      </div>

      {/* Lifetime totals — compact 3-up tiles on phones, full KPI cards on desktop. */}
      <div className="mb-4 grid grid-cols-3 gap-2 md:hidden">
        <MiniTile
          label="Users"
          value={overview?.ok ? overview.data.users.toLocaleString() : "—"}
          sub="lifetime"
        />
        <MiniTile
          label="Msgs"
          value={overview?.ok ? abbrev(overview.data.messages) : "—"}
          sub="user + bot"
        />
        <MiniTile
          label="KB"
          value={overview?.ok ? overview.data.knowledge_base_documents.toLocaleString() : "—"}
          sub="indexed"
        />
      </div>
      <div className="mb-5 hidden grid-cols-3 gap-3 md:grid">
        <KPI
          label="Total users"
          value={overview?.ok ? overview.data.users.toLocaleString() : "—"}
          sublabel="lifetime"
          icon="users"
        />
        <KPI
          label="Total messages"
          value={overview?.ok ? overview.data.messages.toLocaleString() : "—"}
          sublabel="user + assistant"
          icon="message"
        />
        <KPI
          label="Knowledge-base docs"
          value={overview?.ok ? overview.data.knowledge_base_documents.toLocaleString() : "—"}
          sublabel="indexed"
          icon="fileText"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Health */}
        <div className="card overflow-hidden lg:col-span-2">
          <div className="hairline-b flex items-center justify-between px-5 py-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                Health
              </div>
              <div className="mt-0.5 text-[15px] font-semibold tracking-tight">Dependency status</div>
            </div>
            {health?.ok ? (
              failing.length === 0 ? (
                <Badge tone="ok">All checks passing</Badge>
              ) : (
                <Badge tone="bad">{failing.length} failing</Badge>
              )
            ) : (
              <Badge tone="bad">Unreachable</Badge>
            )}
          </div>
          {health && !health.ok ? (
            <div className="p-5">
              <ApiErrorCard title="Health check unavailable" error={health.error} />
            </div>
          ) : (
            <>
              <DepRow
                name="Postgres"
                state={checks?.postgres ?? "fail"}
                hint="Conversation history, settings, KB metadata"
              />
              <DepRow
                name="Redis"
                state={checks?.redis ?? "fail"}
                hint={
                  checks?.redis === "ok"
                    ? "Per-user rate limits, ephemeral context cache"
                    : "Rate limits & context cache — bot still replies, with degraded performance"
                }
              />
            </>
          )}
          <div className="hairline-t flex items-center justify-between bg-[var(--bg-2)]/30 px-5 py-3">
            <div className="inline-flex items-center gap-2 font-mono text-[11.5px] text-[var(--fg-3)]">
              <Icon name="clock" size={11} />
              Checked just now · point-in-time only
            </div>
          </div>
        </div>

        {/* Registry / connection metadata */}
        <div className="card p-5">
          <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
            Connection
          </div>
          <RegistryRow
            label="Channels"
            value={
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {bot.channels.map((c) => (
                  <ChannelPill key={c} channel={c} />
                ))}
              </div>
            }
          />
          <RegistryRow label="Bot ID" value={bot.id} mono small />
          <RegistryRow label="Base URL" value={bot.baseUrl} mono small />
          <RegistryRow label="API key" value="•••••••••• (encrypted)" mono />
          <div className="hairline-t mt-3 flex items-center gap-2 pt-3">
            <BotAdminActions bot={bot} />
          </div>
        </div>
      </div>

      {health?.ok && failing.length > 0 && (
        <div
          className="card mt-5 p-5"
          style={{
            borderColor: "rgba(239,107,107,0.30)",
            background: "linear-gradient(180deg, rgba(239,107,107,0.04), transparent 60%), var(--bg-1)",
          }}
        >
          <div className="flex items-start gap-3">
            <div className="rounded-md p-2" style={{ background: "rgba(239,107,107,0.10)" }}>
              <Icon name="alert" size={16} className="text-rose-300" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h3 className="text-[14px] font-semibold tracking-tight text-rose-200">
                  Currently degraded
                </h3>
                <span className="font-mono text-[11.5px] text-[var(--fg-3)]">
                  {failing.map((f) => f[0].toUpperCase() + f.slice(1)).join(" · ")} failing
                </span>
              </div>
              <div className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-[var(--fg-1)]">
                {failing.includes("redis")
                  ? "Redis is unreachable. The bot still answers users, but per-user rate limiting and ephemeral context caching are disabled — reply latency may be higher than usual."
                  : "A core dependency is unreachable. The bot may not be able to answer users."}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
