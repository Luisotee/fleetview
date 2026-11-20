"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { PromptDiffModal } from "@/components/bot/prompt-diff-modal";
import { PromptHistory } from "@/components/bot/prompt-history";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Badge } from "@/components/primitives";
import { restorePromptVersionAction, revertPromptAction, savePromptAction } from "@/lib/actions/prompt";
import type { PromptVersion } from "@/lib/bots-shared";
import type { Prompt } from "@/lib/bot-api";

export function PromptEditor({
  botId,
  initial,
  initialVersions,
  embedded = false,
  onChanged,
  wholeOverride,
}: {
  botId: string;
  initial: Prompt;
  initialVersions: PromptVersion[];
  /** Rendered inside the Prompt workspace (no page padding of its own). */
  embedded?: boolean;
  /** Called after a save / revert / restore, so the workspace can reload sections and the effective view. */
  onChanged?: (prompt: Prompt, version: PromptVersion) => void;
  /**
   * From /admin/prompt/sections, on bots that have it. There, DELETE /admin/prompt clears
   * only the whole-prompt override (section overrides stay), so Revert is offered only when
   * one exists, and `is_overridden` alone can't tell.
   */
  wholeOverride?: { active: boolean; stale: boolean };
}) {
  const [server, setServer] = useState<Prompt>(initial);
  const [text, setText] = useState(initial.content);
  const [note, setNote] = useState("");
  const [versions, setVersions] = useState<PromptVersion[]>(initialVersions);
  const [selected, setSelected] = useState<PromptVersion | null>(null);
  const [pending, startTransition] = useTransition();
  // Which action is in flight, so only the clicked button shows a spinner.
  const [pendingAction, setPendingAction] = useState<"save" | "revert" | "restore" | null>(null);
  const t = useTranslations("Prompt");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");
  const f = useFormatter();

  const dirty = text !== server.content;
  // Bots with prompt sections report these two fields; older bots omit them.
  const sectionsAware = server.stale !== undefined || server.sections_overridden !== undefined;
  const sectionsOverridden = server.sections_overridden ?? 0;
  const canRevert = wholeOverride ? wholeOverride.active || wholeOverride.stale : server.is_overridden;
  const stats = useMemo(() => {
    const lines = text.split("\n").length;
    const chars = text.length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return { lines, chars, words, estTokens: Math.ceil(chars / 3.7) };
  }, [text]);

  const save = () => {
    setPendingAction("save");
    startTransition(async () => {
      try {
        const res = await savePromptAction(botId, text, note);
        if (res.ok) {
          setServer(res.prompt);
          onChanged?.(res.prompt, res.version);
          setText(res.prompt.content);
          setVersions((prev) => [res.version, ...prev]);
          setNote("");
          toast.success(t("savedToast"));
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error(tErr("actionFailed"));
      } finally {
        setPendingAction(null);
      }
    });
  };

  const revert = () => {
    setPendingAction("revert");
    startTransition(async () => {
      try {
        const res = await revertPromptAction(botId);
        if (res.ok) {
          setServer(res.prompt);
          onChanged?.(res.prompt, res.version);
          setText(res.prompt.content);
          setVersions((prev) => [res.version, ...prev]);
          toast.success(wholeOverride && (res.prompt.sections_overridden ?? 0) > 0 ? t("wholeClearedToast") : t("revertedToast"));
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error(tErr("actionFailed"));
      } finally {
        setPendingAction(null);
      }
    });
  };

  const restore = (version: PromptVersion) => {
    setPendingAction("restore");
    startTransition(async () => {
      try {
        const res = await restorePromptVersionAction(botId, version.id);
        if (res.ok) {
          setServer(res.prompt);
          onChanged?.(res.prompt, res.version);
          setText(res.prompt.content);
          setVersions((prev) => [res.version, ...prev]);
          setSelected(null);
          if (res.sectionsKept) {
            toast.success(t("restoredSectionsKeptToast", { version: version.version, count: res.sectionsKept }));
          } else {
            toast.success(t("restoredToast", { version: version.version }));
          }
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error(tErr("actionFailed"));
      } finally {
        setPendingAction(null);
      }
    });
  };

  const lenDelta = stats.chars - server.default_length;

  return (
    <div className={embedded ? undefined : "mx-auto max-w-[1500px] px-4 pb-24 pt-6 md:px-6 md:pb-6"}>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_320px]">
        <div className="card overflow-hidden">
          <div className="hairline-b flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-3">
              <div className="rounded-md p-1.5" style={{ background: "rgba(91,140,255,0.10)" }}>
                <Icon name="command" size={14} className="text-[#a8c0ff]" />
              </div>
              <div>
                <div className="text-[13.5px] font-semibold tracking-tight">{t("title")}</div>
                <div className="font-mono text-[11.5px] text-[var(--fg-3)]">
                  {server.stale ? (
                    <span className="text-amber-300/90">{t("staleStatus")}</span>
                  ) : wholeOverride?.active ? (
                    <span className="text-amber-300/90">{t("wholeOverrideStatus")}</span>
                  ) : sectionsOverridden > 0 ? (
                    <span className="text-sky-300/90">{t("sectionsOverriddenStatus", { count: sectionsOverridden })}</span>
                  ) : server.is_overridden ? (
                    <span className="text-amber-300/90">{t("overriddenStatus")}</span>
                  ) : (
                    <span className="text-emerald-300/90">{t("defaultStatus")}</span>
                  )}
                  {dirty && <span className="ml-2 text-rose-300">· {t("unsavedInline")}</span>}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("notePlaceholder")}
                aria-label={t("noteLabel")}
                maxLength={200}
                disabled={pending}
                className="input h-8 w-36 text-[12px] md:w-56"
              />
              <Button
                size="sm"
                variant="secondary"
                icon="refresh"
                onClick={revert}
                disabled={!canRevert || pending}
                loading={pending && pendingAction === "revert"}
              >
                {wholeOverride ? t("clearWhole") : t("revert")}
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon="save"
                onClick={save}
                disabled={!dirty || pending}
                loading={pending && pendingAction === "save"}
              >
                {pending && pendingAction === "save" ? common("saving") : t("save")}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-[44px_1fr] font-mono text-[12.5px] leading-[1.7]" style={{ background: "#0b0e14" }}>
            <div className="hairline-r select-none overflow-hidden px-2 py-4 text-right text-[var(--fg-3)]">
              {Array.from({ length: stats.lines }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              className="min-h-[320px] resize-none border-none bg-transparent p-4 font-mono text-[#d6dbe6] outline-none md:min-h-[520px]"
              style={{ lineHeight: 1.7, fontSize: 12.5 }}
            />
          </div>

          <div className="hairline-t flex items-center justify-between px-5 py-2 font-mono text-[11.5px] text-[var(--fg-3)]">
            <div className="flex items-center gap-4">
              <span>{t("statLines", { count: stats.lines })}</span>
              <span>{t("statWords", { count: stats.words })}</span>
              <span>{t("statChars", { count: stats.chars })}</span>
              <span>{t("statTokens", { count: stats.estTokens })}</span>
            </div>
            <span>PUT /admin/prompt</span>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card p-5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">{t("statusTitle")}</div>
            <div className="mt-3 space-y-3">
              <Row label="is_overridden" value={<Badge tone={server.is_overridden ? "warn" : "ok"}>{String(server.is_overridden)}</Badge>} />
              {server.stale !== undefined && (
                <Row label="stale" value={<Badge tone={server.stale ? "warn" : "ok"}>{String(server.stale)}</Badge>} />
              )}
              {server.sections_overridden !== undefined && (
                <Row
                  label={t("sectionsOverridden")}
                  value={<span className="font-mono text-[12px] tabular-nums text-[var(--fg-1)]">{f.number(server.sections_overridden)}</span>}
                />
              )}
              <Row
                label={t("defaultLength")}
                value={<span className="font-mono text-[12px] tabular-nums text-[var(--fg-1)]">{t("charsValue", { count: server.default_length })}</span>}
              />
              <Row
                label={t("currentLength")}
                value={
                  <span className="font-mono text-[12px] tabular-nums text-[var(--fg-1)]">
                    {t("charsValue", { count: stats.chars })}{" "}
                    <span className={lenDelta >= 0 ? "text-emerald-300/80" : "text-rose-300/80"}>
                      ({lenDelta >= 0 ? "+" : ""}
                      {f.number(lenDelta)})
                    </span>
                  </span>
                }
              />
              <Row label={t("unsavedLabel")} value={<Badge tone={dirty ? "bad" : "ok"}>{dirty ? t("yes") : t("no")}</Badge>} />
              <Row label={t("appliesLabel")} value={<span className="text-[12px] text-[var(--fg-1)]">{t("appliesValue")}</span>} />
              <Row
                label={t("lastUpdated")}
                value={
                  <span className="font-mono text-[11.5px] text-[var(--fg-2)]">
                    {server.updated_at ? server.updated_at.slice(0, 16).replace("T", " ") : "—"}
                  </span>
                }
              />
            </div>
          </div>

          <div className="card p-5">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">{t("notesTitle")}</div>
            <ul className="space-y-2 text-[12.5px] leading-relaxed text-[var(--fg-2)]">
              <li className="flex gap-2">
                <span className="mt-0.5 text-[var(--fg-3)]">·</span>{t("note1")}
              </li>
              <li className="flex gap-2">
                <span className="mt-0.5 text-[var(--fg-3)]">·</span>{t("note2")}
              </li>
              {sectionsAware && (
                <li className="flex gap-2">
                  <span className="mt-0.5 text-[var(--fg-3)]">·</span>{t("noteWholeReplacesSections")}
                </li>
              )}
            </ul>
          </div>

          <PromptHistory versions={versions} onSelect={setSelected} />
        </div>
      </div>

      <PromptDiffModal
        open={selected !== null}
        version={selected}
        currentContent={server.content}
        onClose={() => setSelected(null)}
        onRestore={() => selected && restore(selected)}
        restoring={pending && pendingAction === "restore"}
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="font-mono text-[12px] text-[var(--fg-2)]">{label}</div>
      <div>{value}</div>
    </div>
  );
}
