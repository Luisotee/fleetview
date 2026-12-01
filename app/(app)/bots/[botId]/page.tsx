import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { BotContact } from "@/components/bot/bot-contact";
import { ApiErrorCard } from "@/components/bot/api-error";
import { BotAdminActions } from "@/components/bot/bot-admin-actions";
import { Icon } from "@/components/icon";
import {
  Badge,
  BotAvatar,
  ChannelPill,
  KPI,
  MiniStat,
  STATUS_META,
  StatusBadge,
  type Status,
} from "@/components/primitives";
import { getHealth, getOverview, tryBot, type DepState } from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";
import { getCurrentUserOrNull } from "@/lib/current-user";
import { isLlamaCreditsLow } from "@/lib/llama-credits";
import { parseBotDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Compact number for the phone stat tiles (full numbers overflow ~104px cells). */
function abbrev(n: number): string {
  if (n < 1000) return n.toLocaleString();
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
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
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const [t, c, f, me] = await Promise.all([
    getTranslations("BotDetail"),
    getTranslations("Common"),
    getFormatter(),
    getCurrentUserOrNull(),
  ]);
  // Editing, re-keying, and removing registry entries is admin-only (enforced in lib/actions/bots.ts).
  const isAdmin = me?.role === "admin";

  const conn = await getAuthorizedConnection(botId);
  const [health, overview] = conn
    ? await Promise.all([tryBot(() => getHealth(conn)), tryBot(() => getOverview(conn))])
    : [null, null];

  const checks = health?.ok ? health.data.checks : null;
  const failing = checks
    ? (["postgres", "redis"] as const).filter((k) => checks[k] !== "ok")
    : ["postgres", "redis"];
  const status: Status = health?.ok ? health.data.status : "down";
  // null/absent = older bot, no LLAMA_CLOUD_API_KEY, or an unreadable balance: show nothing.
  const credits = overview?.ok ? overview.data.llama_credits : null;

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      {/* Phones: identity hero — desktop renders this in the bot layout header. */}
      <div className="mb-5 flex items-start gap-3 md:hidden">
        <BotAvatar name={bot.name} color={bot.avatarColor} size={56} ring />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[20px] font-semibold tracking-tight">{bot.name}</h1>
            <StatusBadge status={status} label={c(`status.${status}`)} />
          </div>
          {bot.description && (
            <div className="mt-1 text-[12.5px] leading-snug text-[var(--fg-2)]">{bot.description}</div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {bot.channels.map((ch) => (
              <ChannelPill key={ch} channel={ch} />
            ))}
          </div>
        </div>
      </div>
      {/* Phones: "Chat with the bot" under the hero (desktop has it in the layout header). */}
      <div className="mb-5 empty:hidden md:hidden">
        <Suspense fallback={null}>
          <BotContact botId={bot.id} layout="stacked" />
        </Suspense>
      </div>

      {/* Lifetime totals — compact 3-up tiles on phones, full KPI cards on desktop. */}
      <div className="mb-4 grid grid-cols-3 gap-2 md:hidden">
        <MiniStat label={t("statUsers")} value={overview?.ok ? abbrev(overview.data.users) : "—"} sub={t("subLifetime")} />
        <MiniStat
          label={t("statMsgs")}
          value={overview?.ok ? abbrev(overview.data.messages) : "—"}
          sub={t("subUserBot")}
        />
        <MiniStat
          label={t("statKb")}
          value={overview?.ok ? abbrev(overview.data.knowledge_base_documents) : "—"}
          sub={t("subIndexed")}
        />
      </div>
      <div className="mb-5 hidden grid-cols-3 gap-3 md:grid">
        <div className="fade-rise" style={{ animationDelay: "0ms" }}>
          <KPI
            label={t("kpiTotalUsers")}
            value={overview?.ok ? f.number(overview.data.users) : "—"}
            sublabel={t("subLifetime")}
            icon="users"
          />
        </div>
        <div className="fade-rise" style={{ animationDelay: "45ms" }}>
          <KPI
            label={t("kpiTotalMessages")}
            value={overview?.ok ? f.number(overview.data.messages) : "—"}
            sublabel={t("subUserAssistant")}
            icon="message"
          />
        </div>
        <div className="fade-rise" style={{ animationDelay: "90ms" }}>
          <KPI
            label={t("kpiKbDocs")}
            value={overview?.ok ? f.number(overview.data.knowledge_base_documents) : "—"}
            sublabel={t("subIndexed")}
            icon="fileText"
          />
        </div>
      </div>

      {credits && (
        <div className="card mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="shrink-0 rounded-md bg-[var(--bg-2)] p-2">
              <Icon name="fileText" size={16} className="text-[var(--fg-1)]" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                {t("llamaCredits")}
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                <span className="font-mono text-[18px] font-semibold tabular-nums">
                  {f.number(credits.remaining)}
                </span>
                <span className="text-[12px] text-[var(--fg-2)]">{t("llamaCreditsLeft")}</span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--fg-2)]">
            {isLlamaCreditsLow(credits) && (
              <Badge tone={credits.remaining === 0 ? "bad" : "warn"}>
                <Icon name="alert" size={11} />
                {credits.remaining === 0 ? t("llamaCreditsEmpty") : t("llamaCreditsLow")}
              </Badge>
            )}
            <span>{t("llamaCreditsReserve", { count: f.number(credits.reserve) })}</span>
            {credits.tier && <span>{t("llamaCreditsTier", { tier: credits.tier })}</span>}
            {credits.resets_at && (
              <span>
                {t("llamaCreditsResets", {
                  date: f.dateTime(parseBotDate(credits.resets_at), { dateStyle: "medium", timeZone: "UTC" }),
                })}
              </span>
            )}
            <span className="text-[var(--fg-3)]">{t("llamaCreditsShared")}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Health */}
        <div className="card overflow-hidden lg:col-span-2">
          <div className="hairline-b flex items-center justify-between px-5 py-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                {t("health")}
              </div>
              <div className="mt-0.5 text-[15px] font-semibold tracking-tight">{t("dependencyStatus")}</div>
            </div>
            {health?.ok ? (
              failing.length === 0 ? (
                <Badge tone="ok">{t("allChecksPassing")}</Badge>
              ) : (
                <Badge tone="bad">{t("failingCount", { count: failing.length })}</Badge>
              )
            ) : (
              <Badge tone="bad">{t("unreachable")}</Badge>
            )}
          </div>
          {health && !health.ok ? (
            <div className="p-5">
              <ApiErrorCard title={t("healthCheckUnavailable")} error={health.error} />
            </div>
          ) : (
            <>
              <DepRow
                name="Postgres"
                state={checks?.postgres ?? "fail"}
                hint={t("postgresHint")}
              />
              <DepRow
                name="Redis"
                state={checks?.redis ?? "fail"}
                hint={checks?.redis === "ok" ? t("redisHintOk") : t("redisHintFail")}
              />
            </>
          )}
          <div className="hairline-t flex items-center justify-between bg-[var(--bg-2)]/30 px-5 py-3">
            <div className="inline-flex items-center gap-2 font-mono text-[11.5px] text-[var(--fg-3)]">
              <Icon name="clock" size={11} />
              {t("checkedNote")}
            </div>
          </div>
        </div>

        {/* Registry / connection metadata */}
        <div className="card p-5">
          <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
            {t("connection")}
          </div>
          <RegistryRow
            label={t("channels")}
            value={
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {bot.channels.map((ch) => (
                  <ChannelPill key={ch} channel={ch} />
                ))}
              </div>
            }
          />
          <RegistryRow label={t("botId")} value={bot.id} mono small />
          <RegistryRow label={t("baseUrl")} value={bot.baseUrl} mono small />
          <RegistryRow label={t("apiKey")} value={t("apiKeyMasked")} mono />
          {isAdmin && (
            <div className="hairline-t mt-3 flex items-center gap-2 pt-3">
              <BotAdminActions bot={bot} />
            </div>
          )}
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
                  {t("currentlyDegraded")}
                </h3>
                <span className="font-mono text-[11.5px] text-[var(--fg-3)]">
                  {t("failingNames", {
                    names: failing.map((name) => name[0].toUpperCase() + name.slice(1)).join(" · "),
                  })}
                </span>
              </div>
              <div className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-[var(--fg-1)]">
                {failing.includes("redis") ? t("degradedRedis") : t("degradedOther")}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
