import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { ApiErrorCard } from "@/components/bot/api-error";
import { Broadcasts } from "@/components/bot/broadcasts";
import { EmptyState } from "@/components/primitives";
import { getBroadcastPlatforms, listBroadcasts, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

export default async function BroadcastsPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const conn = await getAuthorizedConnection(botId);
  const [list, platforms] = conn
    ? await Promise.all([
        tryBot(() => listBroadcasts(conn, { limit: PAGE_SIZE, offset: 0 })),
        tryBot(() => getBroadcastPlatforms(conn)),
      ])
    : [null, null];

  if (!list || !list.ok) {
    const t = await getTranslations("Broadcasts");
    // A deployment from before broadcasts has no /admin/broadcasts route at all.
    const unsupported = list?.ok === false && list.error.kind === "http" && list.error.status === 404;
    return (
      <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
        {unsupported ? (
          <div className="card">
            <EmptyState icon="send" title={t("unsupportedTitle")} hint={t("unsupportedHint")} />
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

  return (
    <Broadcasts
      botId={botId}
      initial={list.data.broadcasts}
      total={list.data.total}
      pageSize={PAGE_SIZE}
      // Unreachable platform probe → no toggles; sending with none selected lets the bot
      // use whatever it can reach, and it answers 503 if that's nothing.
      platforms={platforms?.ok ? platforms.data.platforms : []}
    />
  );
}
