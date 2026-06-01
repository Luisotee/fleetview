"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";

import { Icon } from "@/components/icon";
import { Badge, type Tone } from "@/components/primitives";
import type { PromptVersion, PromptVersionAction } from "@/lib/bots-shared";

const ACTION_TONE: Record<PromptVersionAction, Tone> = {
  save: "neutral",
  revert: "warn",
  restore: "info",
};

/**
 * Right-sidebar card listing the prompt's version history (newest first). Each
 * row is a button that opens the diff modal for that version. Content snapshots
 * live on the client already, so selection is instant.
 */
export function PromptHistory({
  versions,
  onSelect,
}: {
  versions: PromptVersion[];
  onSelect: (version: PromptVersion) => void;
}) {
  const t = useTranslations("Prompt");
  const f = useFormatter();
  const now = useNow();

  const actionLabel: Record<PromptVersionAction, string> = {
    save: t("actionSaved"),
    revert: t("actionReverted"),
    restore: t("actionRestored"),
  };

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center gap-2">
        <Icon name="history" size={14} className="text-[var(--fg-3)]" />
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">{t("historyTitle")}</div>
      </div>

      {versions.length === 0 ? (
        <p className="text-[12.5px] leading-relaxed text-[var(--fg-3)]">{t("emptyHistory")}</p>
      ) : (
        <ul className="-mx-2 max-h-[420px] space-y-0.5 overflow-y-auto">
          {versions.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => onSelect(v)}
                className="w-full rounded-md px-2 py-2 text-left transition-colors hover:bg-[rgba(255,255,255,0.04)]"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[12px] font-semibold text-[var(--fg-1)]">v{v.version}</span>
                  <Badge tone={ACTION_TONE[v.action]}>{actionLabel[v.action]}</Badge>
                  <span className="ml-auto whitespace-nowrap font-mono text-[11px] text-[var(--fg-3)]">
                    {f.relativeTime(new Date(v.createdAt), now)}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-[var(--fg-3)]">
                  <Icon name="user" size={11} />
                  <span className="truncate">{v.author}</span>
                </div>
                {v.note && (
                  <div className="mt-1 truncate text-[12px] italic text-[var(--fg-2)]">“{v.note}”</div>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="hairline-t mt-3 pt-3 text-[11.5px] leading-relaxed text-[var(--fg-3)]">{t("historyNote")}</p>
    </div>
  );
}
