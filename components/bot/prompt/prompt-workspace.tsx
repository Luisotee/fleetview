"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Segmented } from "@/components/bot/controls";
import { PromptEditor } from "@/components/bot/prompt-editor";
import { EffectiveView } from "@/components/bot/prompt/effective-view";
import { SectionsView } from "@/components/bot/prompt/sections-view";
import { getPromptAction, getPromptSectionsAction, revertPromptAction } from "@/lib/actions/prompt";
import type { EffectivePrompt, Processes, Prompt, PromptSections } from "@/lib/bot-api";
import type { PromptVersion } from "@/lib/bots-shared";

type View = "effective" | "sections" | "whole";
const VIEWS: View[] = ["effective", "sections", "whole"];

/**
 * The Prompt tab for bots with prompt sections: what the model really gets (Effective),
 * the per-section editor (Sections), and the legacy whole-prompt editor (Whole prompt).
 * Every change in one view refreshes the others: sections change the legacy content, and
 * both change the effective prompt.
 */
export function PromptWorkspace({
  botId,
  initialPrompt,
  initialSections,
  initialWholeVersions,
  initialSectionVersions,
  initialEffective,
  effectiveError,
  effectiveSupported,
  processes,
}: {
  botId: string;
  initialPrompt: Prompt;
  initialSections: PromptSections;
  initialWholeVersions: PromptVersion[];
  initialSectionVersions: PromptVersion[];
  initialEffective: EffectivePrompt | null;
  effectiveError: string | null;
  effectiveSupported: boolean;
  processes: Processes | null;
}) {
  const t = useTranslations("PromptWorkspace");
  const tErr = useTranslations("Errors");
  const [view, setView] = useState<View>("effective");
  const [prompt, setPrompt] = useState(initialPrompt);
  const [sections, setSections] = useState(initialSections);
  const [wholeVersions, setWholeVersions] = useState(initialWholeVersions);
  const [sectionVersions, setSectionVersions] = useState(initialSectionVersions);
  const [selected, setSelected] = useState(initialSections.sections[0]?.key ?? "");
  const [reloadSignal, setReloadSignal] = useState(0);
  const [clearing, startClear] = useTransition();

  // Background refreshes: a failure keeps the last good state (the views show their own errors).
  const refreshPrompt = () =>
    getPromptAction(botId)
      .then((res) => res.ok && setPrompt(res.prompt))
      .catch(() => {});

  // Every section answer (a 409's fresh sections too) can change the composed prompt.
  const onSectionsChanged = (next: PromptSections, version?: PromptVersion) => {
    setSections(next);
    if (version) setSectionVersions((v) => [version, ...v]);
    setReloadSignal((n) => n + 1);
    void refreshPrompt();
  };

  const onWholeChanged = (next: Prompt, version: PromptVersion) => {
    setPrompt(next);
    setWholeVersions((v) => [version, ...v]);
    setReloadSignal((n) => n + 1);
    // The whole override's state lives on the sections answer.
    void getPromptSectionsAction(botId)
      .then((res) => res.ok && setSections(res.sections))
      .catch(() => {});
  };

  const clearWhole = () =>
    startClear(async () => {
      try {
        const res = await revertPromptAction(botId);
        if (res.ok) {
          onWholeChanged(res.prompt, res.version);
          toast.success(t("wholeClearedToast"));
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error(tErr("actionFailed"));
      }
    });

  const editFromEffective = (key: string) => {
    if (key === "whole_override") {
      setView("whole");
      return;
    }
    setSelected(key);
    setView("sections");
  };

  return (
    <div className="mx-auto max-w-[1500px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <Segmented
          label={t("viewLabel")}
          options={VIEWS.map((v) => ({ value: v, label: t(`view.${v}`) }))}
          value={view}
          onChange={setView}
        />
        <p className="max-w-xl text-[12px] leading-relaxed text-[var(--fg-3)]">{t(`viewHint.${view}`)}</p>
      </div>

      {/* Effective and Sections stay mounted while hidden, so the chat selection and unsaved
          section drafts survive a switch; the legacy editor remounts to pick up the latest
          content (a section change rewrites it). */}
      <div hidden={view !== "effective"}>
        <EffectiveView
          botId={botId}
          initial={initialEffective}
          initialError={effectiveError}
          supported={effectiveSupported}
          processes={processes}
          reloadSignal={reloadSignal}
          onEditSection={editFromEffective}
        />
      </div>
      <div hidden={view !== "sections"}>
        <SectionsView
          botId={botId}
          sections={sections}
          versions={sectionVersions}
          selected={selected}
          onSelect={setSelected}
          onChanged={onSectionsChanged}
          onClearWhole={clearWhole}
          clearingWhole={clearing}
        />
      </div>
      {view === "whole" && (
        <PromptEditor
          botId={botId}
          initial={prompt}
          initialVersions={wholeVersions}
          embedded
          onChanged={onWholeChanged}
          wholeOverride={sections.whole_override}
        />
      )}
    </div>
  );
}
