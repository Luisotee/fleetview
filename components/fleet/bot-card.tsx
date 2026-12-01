import { getFormatter, getTranslations } from "next-intl/server";
import Link from "next/link";

import { Icon } from "@/components/icon";
import {
  BotAvatar,
  ChannelPill,
  DepInline,
  STATUS_META,
  StatusBadge,
  type Status,
} from "@/components/primitives";
import type { Overview } from "@/lib/bot-api";
import type { Bot } from "@/lib/bots-shared";
import { isLlamaCreditsLow } from "@/lib/llama-credits";

export type FleetBotView = {
  bot: Bot;
  status: Status;
  checks: { postgres: boolean; redis: boolean } | null;
  overview: Overview | null;
};

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div className="text-[10.5px] uppercase tracking-wider text-[var(--fg-3)]">{label}</div>
      <div className="mt-0.5 font-mono text-[16px] font-semibold tabular-nums">{value}</div>
    </div>
  );
}

export async function BotCard({ view, index = 0 }: { view: FleetBotView; index?: number }) {
  const { bot, status, checks, overview } = view;
  const m = STATUS_META[status];
  const [t, c, f] = await Promise.all([
    getTranslations("Fleet"),
    getTranslations("Common"),
    getFormatter(),
  ]);
  const num = (n: number | undefined) => (n === undefined ? "—" : f.number(n));

  return (
    <Link
      href={`/bots/${bot.id}`}
      className="card card-interactive fade-rise group relative block cursor-pointer"
      style={{ animationDelay: `${Math.min(index, 6) * 45}ms` }}
    >
      <div
        className="absolute inset-x-0 top-0 h-px opacity-70 transition-opacity duration-200 group-hover:opacity-100"
        style={{ background: `linear-gradient(90deg, transparent, ${m.color}AA 50%, transparent)` }}
      />
      <div className="p-4 md:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BotAvatar name={bot.name} color={bot.avatarColor} size={40} />
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold tracking-tight">{bot.name}</h3>
              <div className="truncate text-[12.5px] text-[var(--fg-2)]">
                {bot.description || bot.baseUrl}
              </div>
            </div>
          </div>
          <StatusBadge status={status} label={c(`status.${status}`)} />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {bot.channels.map((c) => (
            <ChannelPill key={c} channel={c} />
          ))}
          {/* Plain span, not a link: the whole card is already a <Link>. */}
          {!!overview?.open_bug_reports && (
            <span
              className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium"
              style={{ background: "rgba(245,180,84,0.10)", color: "#fcd34d", border: "1px solid rgba(245,180,84,0.25)" }}
            >
              <Icon name="bug" size={11} />
              {t("openBugReports", { count: overview.open_bug_reports })}
            </span>
          )}
          {isLlamaCreditsLow(overview?.llama_credits) && (
            <span
              className={`${overview?.open_bug_reports ? "" : "ml-auto "}inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium`}
              style={{ background: "rgba(245,180,84,0.10)", color: "#fcd34d", border: "1px solid rgba(245,180,84,0.25)" }}
            >
              <Icon name="alert" size={11} />
              {t("llamaCreditsLow")}
            </span>
          )}
        </div>

        <div className="mt-5 grid grid-cols-3 gap-3">
          <Stat label={t("cardUsers")} value={num(overview?.users)} />
          <Stat label={t("cardMessages")} value={num(overview?.messages)} />
          <Stat label={t("cardKbDocs")} value={num(overview?.knowledge_base_documents)} />
        </div>

        <div className="hairline-t mt-4 flex items-center justify-between pt-4">
          <DepInline label="Postgres" ok={checks?.postgres ?? false} />
          <DepInline label="Redis" ok={checks?.redis ?? false} />
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--fg-3)] transition-colors group-hover:text-[var(--fg-1)]">
            <Icon
              name="chevronRight"
              size={12}
              className="transition-transform duration-200 group-hover:translate-x-0.5"
            />{" "}
            {t("open")}
          </span>
        </div>
      </div>
    </Link>
  );
}
