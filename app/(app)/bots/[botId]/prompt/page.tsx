import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { ApiErrorCard } from "@/components/bot/api-error";
import { PromptEditor } from "@/components/bot/prompt-editor";
import { getPrompt, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";
import { listPromptVersions } from "@/lib/registry";

export const dynamic = "force-dynamic";

export default async function PromptPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const conn = await getAuthorizedConnection(botId);
  const result = conn ? await tryBot(() => getPrompt(conn)) : null;

  if (!result || !result.ok) {
    const t = await getTranslations("Prompt");
    return (
      <div className="mx-auto max-w-[1500px] px-6 py-6">
        <ApiErrorCard
          title={t("loadError")}
          error={result?.ok === false ? result.error : { kind: "unreachable", message: "Bot not found" }}
        />
      </div>
    );
  }

  const versions = await listPromptVersions(botId);

  return <PromptEditor botId={botId} initial={result.data} initialVersions={versions} />;
}
