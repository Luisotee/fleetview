import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { ApiErrorCard } from "@/components/bot/api-error";
import { BugReports } from "@/components/bot/bug-reports";
import { EmptyState } from "@/components/primitives";
import { listBugReports, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;
/** The tab opens on what still needs triage. */
const INITIAL_STATUS = "open";

export default async function BugReportsPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const conn = await getAuthorizedConnection(botId);
  const list = conn
    ? await tryBot(() => listBugReports(conn, { status: INITIAL_STATUS, limit: PAGE_SIZE, offset: 0 }))
    : null;

  if (!list || !list.ok) {
    const t = await getTranslations("BugReports");
    // A deployment from before bug reports has no /admin/bug-reports route at all.
    const unsupported = list?.ok === false && list.error.kind === "http" && list.error.status === 404;
    return (
      <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
        {unsupported ? (
          <div className="card">
            <EmptyState icon="bug" title={t("unsupportedTitle")} hint={t("unsupportedHint")} />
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
    <BugReports
      botId={botId}
      botName={bot.name}
      botColor={bot.avatarColor}
      initial={list.data}
      initialStatus={INITIAL_STATUS}
      pageSize={PAGE_SIZE}
    />
  );
}
