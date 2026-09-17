import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { ApiErrorCard } from "@/components/bot/api-error";
import { KnowledgeBase } from "@/components/bot/knowledge-base";
import { getKbDocuments, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function KnowledgePage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const conn = await getAuthorizedConnection(botId);
  const result = conn ? await tryBot(() => getKbDocuments(conn, { limit: 100, offset: 0 })) : null;

  if (!result || !result.ok) {
    const t = await getTranslations("Knowledge");
    return (
      <div className="mx-auto max-w-[1400px] px-6 py-6">
        <ApiErrorCard
          title={t("loadError")}
          error={result?.ok === false ? result.error : { kind: "unreachable", message: "Bot not found" }}
        />
      </div>
    );
  }

  return <KnowledgeBase botId={botId} initial={result.data.documents} total={result.data.total} />;
}
