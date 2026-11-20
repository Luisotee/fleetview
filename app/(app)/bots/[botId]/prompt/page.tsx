import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { ApiErrorCard } from "@/components/bot/api-error";
import { PromptEditor } from "@/components/bot/prompt-editor";
import { PromptWorkspace } from "@/components/bot/prompt/prompt-workspace";
import {
  getEffectivePrompt,
  getProcesses,
  getPrompt,
  getPromptSections,
  orNullOn404,
  tryBot,
} from "@/lib/bot-api";
import { getAuthorizedConnection, getVisibleBot } from "@/lib/access";
import { listPromptVersions } from "@/lib/registry";

export const dynamic = "force-dynamic";

export default async function PromptPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = await getVisibleBot(botId);
  if (!bot) notFound();

  const conn = await getAuthorizedConnection(botId);
  // The section, effective and process routes are optional: a bot that predates them
  // answers 404, which reads as null and keeps today's whole-prompt editor.
  const [result, sections, effective, processes] = conn
    ? await Promise.all([
        tryBot(() => getPrompt(conn)),
        tryBot(() => orNullOn404(() => getPromptSections(conn))),
        tryBot(() => orNullOn404(() => getEffectivePrompt(conn))),
        tryBot(() => orNullOn404(() => getProcesses(conn))),
      ])
    : [null, null, null, null];

  // A sections failure other than 404 is an error, not an older bot: the legacy editor would
  // misread `is_overridden` (true when only sections apply) and offer a revert that does nothing.
  if (!result || !result.ok || (sections && !sections.ok)) {
    const t = await getTranslations("Prompt");
    const error =
      result?.ok === false
        ? result.error
        : sections?.ok === false
          ? sections.error
          : { kind: "unreachable" as const, message: "Bot not found" };
    return (
      <div className="mx-auto max-w-[1500px] px-6 py-6">
        <ApiErrorCard title={t("loadError")} error={error} />
      </div>
    );
  }

  if (!sections?.ok || !sections.data) {
    // Older bot (the sections route answers 404): the whole-prompt editor, as before.
    const versions = await listPromptVersions(botId);
    return <PromptEditor botId={botId} initial={result.data} initialVersions={versions} />;
  }

  const [wholeVersions, sectionVersions] = await Promise.all([
    listPromptVersions(botId, "whole"),
    listPromptVersions(botId, "sections"),
  ]);

  return (
    <PromptWorkspace
      botId={botId}
      initialPrompt={result.data}
      initialSections={sections.data}
      initialWholeVersions={wholeVersions}
      initialSectionVersions={sectionVersions}
      initialEffective={effective?.ok ? effective.data : null}
      effectiveSupported={!(effective?.ok && effective.data === null)}
      effectiveError={effective?.ok === false ? effective.error.message : null}
      processes={processes?.ok ? processes.data : null}
    />
  );
}
