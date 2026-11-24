import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { ApiErrorCard } from "@/components/bot/api-error";
import { ScheduledSends } from "@/components/bot/scheduled-sends/scheduled-sends";
import { EmptyState } from "@/components/primitives";
import { getBroadcastPlatforms, getSettings, listScheduledSends, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";
import { isValidTimeZone, pickTimeZone } from "@/lib/broadcast-eta";
import { settingString } from "@/lib/settings-shared";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

export default async function ScheduledSendsPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const conn = await getAuthorizedConnection(botId);
  const [list, platforms] = conn
    ? await Promise.all([
        tryBot(() => listScheduledSends(conn, { limit: PAGE_SIZE, offset: 0 })),
        tryBot(() => getBroadcastPlatforms(conn)),
      ])
    : [null, null];

  if (!list || !list.ok) {
    const t = await getTranslations("ScheduledSends");
    // A deployment from before scheduled sends has no /admin/scheduled-sends route at all.
    const unsupported = list?.ok === false && list.error.kind === "http" && list.error.status === 404;
    return (
      <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
        {unsupported ? (
          <div className="card">
            <EmptyState icon="clock" title={t("unsupportedTitle")} hint={t("unsupportedHint")} />
          </div>
        ) : (
          <ApiErrorCard
            title={t("loadError")}
            error={list?.ok === false ? list.error : { kind: "unreachable", message: "Bot not found" }}
          />
        )}
      </div>
    );
  }

  // The zone new sends are created in: the bot says it; an early build that doesn't falls
  // back to the same order the bot resolves it in.
  let timeZone = list.data.timezone;
  if (!isValidTimeZone(timeZone) && conn) {
    const settings = await tryBot(() => getSettings(conn));
    const s = settings.ok ? settings.data.settings : [];
    timeZone = pickTimeZone(
      settingString(s, "bot_timezone"),
      settingString(s, "weekly_recap_timezone"),
      settingString(s, "broadcast_timezone"),
    );
  }

  return (
    <ScheduledSends
      botId={botId}
      initial={list.data.scheduled_sends}
      total={list.data.total}
      pageSize={PAGE_SIZE}
      weeklyRecap={list.data.weekly_recap}
      regions={list.data.regions ?? []}
      regionFilter={list.data.region_filter !== false}
      timeZone={pickTimeZone(timeZone)}
      platforms={platforms?.ok ? platforms.data.platforms : []}
    />
  );
}
