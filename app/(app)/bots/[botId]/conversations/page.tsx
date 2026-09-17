import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { ApiErrorCard } from "@/components/bot/api-error";
import { Conversations } from "@/components/bot/conversations";
import { getUsers, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";

export const dynamic = "force-dynamic";

const PAGE = 25;

export default async function ConversationsPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const conn = await getAuthorizedConnection(botId);
  const result = conn ? await tryBot(() => getUsers(conn, { limit: PAGE, offset: 0 })) : null;

  if (!result || !result.ok) {
    const t = await getTranslations("Conversations");
    return (
      <div className="px-3 py-3 md:px-6 md:py-6">
        <ApiErrorCard
          title={t("loadError")}
          error={result?.ok === false ? result.error : { kind: "unreachable", message: "Bot not found" }}
        />
      </div>
    );
  }

  return (
    <div className="px-3 py-3 md:px-6 md:py-6">
      <Conversations
        botId={botId}
        botName={bot.name}
        botColor={bot.avatarColor}
        primaryChannel={bot.channels[0] ?? "whatsapp"}
        initial={result.data}
        pageSize={PAGE}
      />
    </div>
  );
}
