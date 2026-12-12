"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { useMemo } from "react";

import { Button } from "@/components/button";
import { Modal } from "@/components/modal";
import type { PromptVersion, PromptVersionAction } from "@/lib/bots-shared";
import { sideBySide, SideBySideDiff } from "@/components/bot/side-by-side-diff";

/**
 * Side-by-side diff of a historical version (left) against the current live
 * prompt (right), with a Restore action. Compares `version.content` to
 * `currentContent`, so it answers "what changes if I restore this".
 */
export function PromptDiffModal({
  open,
  version,
  currentContent,
  onClose,
  onRestore,
  restoring,
}: {
  open: boolean;
  version: PromptVersion | null;
  currentContent: string;
  onClose: () => void;
  /** Absent: the version can't be restored (e.g. its section no longer exists), so no Restore button. */
  onRestore?: () => void;
  restoring: boolean;
}) {
  const t = useTranslations("Prompt");
  const common = useTranslations("Common");
  const f = useFormatter();
  const now = useNow();

  const tooLarge = (version?.content.length ?? 0) > 100_000 || currentContent.length > 100_000;
  const { rows, added, removed } = useMemo(
    () => (tooLarge ? { rows: [], added: 0, removed: 0 } : sideBySide(version?.content ?? "", currentContent)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, currentContent],
  );
  const identical = !tooLarge && added === 0 && removed === 0;

  if (!version) return null;

  const actionLabel: Record<PromptVersionAction, string> = {
    save: t("actionSaved"),
    revert: t("actionReverted"),
    restore: t("actionRestored"),
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("diffTitle", { version: version.version })}
      width={920}
      footer={
        <>
          <Button size="sm" variant="secondary" onClick={onClose}>
            {common("cancel")}
          </Button>
          {onRestore && (
            <Button
              size="sm"
              variant="primary"
              icon="refresh"
              onClick={onRestore}
              disabled={identical}
              loading={restoring}
            >
              {t("restore")}
            </Button>
          )}
        </>
      }
    >
      <div className="mb-3 grid grid-cols-2 gap-3 font-mono text-[11.5px]">
        <div className="text-[var(--fg-2)]">
          <span className="font-semibold text-[var(--fg-1)]">v{version.version}</span> · {actionLabel[version.action]} ·{" "}
          {f.relativeTime(new Date(version.createdAt), now)}
        </div>
        <div className="flex items-center justify-between text-[var(--fg-2)]">
          <span className="font-semibold text-[var(--fg-1)]">{t("currentCol")}</span>
          {identical ? (
            <span className="text-[var(--fg-3)]">{t("diffIdentical")}</span>
          ) : (
            <span>
              <span className="text-emerald-300/90">+{added}</span>{" "}
              <span className="text-rose-300/90">−{removed}</span>
            </span>
          )}
        </div>
      </div>

      {tooLarge ? (
        <p className="text-[12.5px] text-[var(--fg-2)]">{t("diffTooLarge")}</p>
      ) : (
        <SideBySideDiff rows={rows} />
      )}
    </Modal>
  );
}
