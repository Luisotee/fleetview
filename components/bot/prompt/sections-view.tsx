"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Notice } from "@/components/bot/controls";
import { PromptDiffModal } from "@/components/bot/prompt-diff-modal";
import { PromptHistory } from "@/components/bot/prompt-history";
import { SectionConflictModal } from "@/components/bot/prompt/section-conflict-modal";
import { Button } from "@/components/button";
import { Badge, type Tone } from "@/components/primitives";
import {
  resetSectionAction,
  restoreSectionVersionAction,
  saveSectionAction,
  type SectionResult,
} from "@/lib/actions/prompt";
import { PROMPT_SECTION_MAX, type PromptSection, type PromptSections, type PromptSectionStatus } from "@/lib/bot-api/schemas";
import type { PromptVersion } from "@/lib/bots-shared";
import { sectionBaseline } from "@/lib/prompt-shared";
import { cn, parseBotDate } from "@/lib/utils";

const STATUS_TONE: Record<PromptSectionStatus, Tone> = { default: "neutral", override: "accent", stale: "warn" };

/** Which text the conflict modal compares against the new default, and why it opened. */
type Conflict = { key: string; mine: string; reason: "stale" | "409" };

/**
 * Per-section editor. Each save carries the `default_hash` the editor loaded, so a code
 * change to that section since then comes back as a 409 and opens the conflict modal
 * instead of silently shadowing the new default.
 */
export function SectionsView({
  botId,
  sections,
  versions,
  selected,
  onSelect,
  onChanged,
  onClearWhole,
  clearingWhole,
}: {
  botId: string;
  sections: PromptSections;
  versions: PromptVersion[];
  selected: string;
  onSelect: (key: string) => void;
  /** A change went through (or a 409 brought fresh sections): the workspace stores them. */
  onChanged: (sections: PromptSections, version?: PromptVersion) => void;
  onClearWhole: () => void;
  clearingWhole: boolean;
}) {
  const t = useTranslations("PromptWorkspace");
  const tErr = useTranslations("Errors");
  const f = useFormatter();
  // Unsaved text per section, so switching sections doesn't lose an edit.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [historyPick, setHistoryPick] = useState<PromptVersion | null>(null);
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"save" | "default" | "mine" | "restore" | null>(null);

  const section = sections.sections.find((s) => s.key === selected) ?? sections.sections[0];
  if (!section) {
    return (
      <div className="card p-6 text-[13px] text-[var(--fg-2)]">{t("noSections")}</div>
    );
  }
  const baseline = sectionBaseline(section);
  const text = drafts[section.key] ?? baseline;
  const dirty = text !== baseline;
  const sectionVersions = versions.filter((v) => v.section === section.key);

  const dropDraft = (key: string) =>
    setDrafts((d) => {
      const next = { ...d };
      delete next[key];
      return next;
    });

  /** Run a section mutation; a 409 reloads and opens the diff against the new default. */
  const run = (kind: NonNullable<typeof busy>, key: string, mine: string, call: () => Promise<SectionResult>, toastKey: string) => {
    setBusy(kind);
    startTransition(async () => {
      try {
        const res = await call();
        if (res.ok) {
          onChanged(res.sections, res.version);
          dropDraft(key);
          setConflict(null);
          setHistoryPick(null);
          toast.success(t(toastKey as "savedToast"));
        } else if (res.conflict) {
          onChanged(res.conflict);
          setConflict({ key, mine, reason: "409" });
          toast.error(t("conflictToast"));
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error(tErr("actionFailed"));
      } finally {
        setBusy(null);
      }
    });
  };

  const save = (key: string, content: string, kind: "save" | "mine") => {
    const target = sections.sections.find((s) => s.key === key);
    if (!target) return;
    run(kind, key, content, () => saveSectionAction(botId, { key, content, baseHash: target.default_hash }), "savedToast");
  };
  const applyDefault = (key: string, kind: "save" | "default") =>
    run(kind, key, "", () => resetSectionAction(botId, key), "resetToast");

  const conflictSection = conflict ? sections.sections.find((s) => s.key === conflict.key) : undefined;

  return (
    <div className="space-y-4">
      {sections.whole_override.active && (
        <Notice
          tone="warn"
          icon="alert"
          action={
            <Button size="xs" variant="secondary" icon="refresh" onClick={onClearWhole} loading={clearingWhole}>
              {t("clearWhole")}
            </Button>
          }
        >
          {t("wholeActive")}
        </Notice>
      )}
      {sections.whole_override.stale && (
        <Notice tone="info" icon="alertCircle">
          {t("wholeStale")}
        </Notice>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[260px_1fr_300px]">
        {/* Section list */}
        <div className="card overflow-hidden self-start">
          {sections.sections.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => onSelect(s.key)}
              aria-current={s.key === section.key}
              className={cn(
                "hairline-b flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors last:border-b-0",
                s.key === section.key ? "bg-[rgba(91,140,255,0.08)]" : "hover:bg-[var(--bg-2)]",
              )}
            >
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium">{s.title}</span>
                <span className="block font-mono text-[11px] text-[var(--fg-3)]">
                  {s.key} · {t("chars", { count: s.effective.length })}
                  {drafts[s.key] !== undefined && <span className="text-rose-300"> · {t("unsaved")}</span>}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <Badge tone={STATUS_TONE[s.status]}>{t(`status.${s.status}`)}</Badge>
                {s.orphan ? (
                  <Badge tone="bad">{t("orphan")}</Badge>
                ) : (
                  s.applied === false && <Badge tone="warn">{t("shadowed")}</Badge>
                )}
              </span>
            </button>
          ))}
        </div>

        {/* Editor */}
        <div className="card overflow-hidden">
          <div className="hairline-b flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-semibold tracking-tight">{section.title}</span>
                <Badge tone={STATUS_TONE[section.status]}>{t(`status.${section.status}`)}</Badge>
              </div>
              <div className="font-mono text-[11.5px] text-[var(--fg-3)]">
                {section.override_updated_at
                  ? t("overrideSince", {
                      date: f.dateTime(parseBotDate(section.override_updated_at), { dateStyle: "medium", timeStyle: "short" }),
                    })
                  : t("followsCode")}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {dirty && (
                <Button size="sm" variant="ghost" onClick={() => dropDraft(section.key)} disabled={pending}>
                  {t("discard")}
                </Button>
              )}
              <Button
                size="sm"
                variant={section.orphan ? "danger" : "secondary"}
                icon={section.orphan ? "trash" : "refresh"}
                onClick={() => applyDefault(section.key, "default")}
                disabled={section.override === null || pending}
                loading={busy === "default" && !conflict}
              >
                {section.orphan ? t("deleteOrphan") : t("useDefault")}
              </Button>
              {!section.orphan && (
                <Button
                  size="sm"
                  variant="primary"
                  icon="save"
                  onClick={() => save(section.key, text, "save")}
                  disabled={!dirty || pending}
                  loading={busy === "save"}
                >
                  {t("save")}
                </Button>
              )}
            </div>
          </div>

          {section.orphan && (
            <div className="hairline-b px-5 py-3">
              <Notice tone="bad" icon="alert">
                {t("orphanNotice")}
              </Notice>
            </div>
          )}

          {section.status === "stale" && !section.orphan && (
            <div className="hairline-b px-5 py-3">
              <Notice
                tone="warn"
                icon="alert"
                action={
                  <Button
                    size="xs"
                    variant="secondary"
                    icon="eye"
                    onClick={() => setConflict({ key: section.key, mine: section.override ?? "", reason: "stale" })}
                  >
                    {t("review")}
                  </Button>
                }
              >
                {t("staleNotice")}
              </Notice>
            </div>
          )}

          <textarea
            value={text}
            onChange={(e) => setDrafts((d) => ({ ...d, [section.key]: e.target.value }))}
            readOnly={section.orphan === true}
            maxLength={PROMPT_SECTION_MAX}
            spellCheck={false}
            placeholder={section.key === "operator" ? t("operatorPlaceholder") : undefined}
            className="block min-h-[320px] w-full resize-y border-none bg-[#0b0e14] p-4 font-mono text-[12.5px] leading-[1.7] text-[#d6dbe6] outline-none md:min-h-[460px]"
          />
          <div className="hairline-t flex flex-wrap items-center justify-between gap-2 px-5 py-2 font-mono text-[11.5px] text-[var(--fg-3)]">
            <span>
              {t("chars", { count: text.length })}
              {text.length === 0 && <span className="ml-2 text-amber-300/90">· {t("emptyOmits")}</span>}
              {dirty && text === section.default && <span className="ml-2">· {t("equalsDefault")}</span>}
            </span>
            <span>PUT /admin/prompt/sections/{section.key}</span>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card p-5 text-[12.5px] leading-relaxed text-[var(--fg-2)]">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">{t("howTitle")}</div>
            <p>{t("howBody")}</p>
          </div>
          <PromptHistory versions={sectionVersions} onSelect={setHistoryPick} />
        </div>
      </div>

      <SectionConflictModal
        open={!!conflict && !!conflictSection}
        title={conflict?.reason === "409" ? t("conflictTitle409") : t("conflictTitleStale")}
        mine={conflict?.mine ?? ""}
        newDefault={conflictSection?.default ?? ""}
        onClose={() => setConflict(null)}
        onUseDefault={() => conflict && applyDefault(conflict.key, "default")}
        onKeepMine={() => conflict && save(conflict.key, conflict.mine, "mine")}
        busy={busy === "default" || busy === "mine" ? busy : null}
      />

      <PromptDiffModal
        open={historyPick !== null}
        version={historyPick}
        currentContent={baseline}
        onClose={() => setHistoryPick(null)}
        // An orphan's key is gone from the code, so the bot refuses a PUT to it: no Restore.
        onRestore={
          section.orphan
            ? undefined
            : () =>
                historyPick &&
                run("restore", section.key, historyPick.content, () => restoreSectionVersionAction(botId, historyPick.id), "restoredToast")
        }
        restoring={busy === "restore"}
      />
    </div>
  );
}

export type { PromptSection };
