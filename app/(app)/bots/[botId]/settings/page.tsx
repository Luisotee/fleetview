import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { ApiErrorCard } from "@/components/bot/api-error";
import { SettingsForm } from "@/components/bot/settings-form";
import { getProcesses, getSettings, orNullOn404, tryBot } from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const conn = await getAuthorizedConnection(botId);
  // /admin/processes is optional (404 on older bots → no Processes card).
  const [result, processes] = conn
    ? await Promise.all([tryBot(() => getSettings(conn)), tryBot(() => orNullOn404(() => getProcesses(conn)))])
    : [null, null];

  if (!result || !result.ok) {
    const t = await getTranslations("Settings");
    return (
      <div className="mx-auto max-w-[1200px] px-6 py-6">
        <ApiErrorCard
          title={t("loadError")}
          error={result?.ok === false ? result.error : { kind: "unreachable", message: "Bot not found" }}
        />
      </div>
    );
  }

  return (
    <SettingsForm
      botId={botId}
      initial={result.data.settings}
      processes={processes?.ok ? processes.data : null}
    />
  );
}
