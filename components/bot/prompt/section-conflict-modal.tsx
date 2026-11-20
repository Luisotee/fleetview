"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { Button } from "@/components/button";
import { Modal } from "@/components/modal";
import { sideBySide, SideBySideDiff } from "@/components/bot/side-by-side-diff";

/**
 * "The code default changed under your text": the operator's text (left) against the new
 * code default (right), with the two ways out. Used for a stale override and for a save
 * the bot refused with 409.
 */
export function SectionConflictModal({
  open,
  title,
  mine,
  newDefault,
  onClose,
  onUseDefault,
  onKeepMine,
  busy,
}: {
  open: boolean;
  title: string;
  mine: string;
  newDefault: string;
  onClose: () => void;
  onUseDefault: () => void;
  onKeepMine: () => void;
  busy: "default" | "mine" | null;
}) {
  const t = useTranslations("PromptWorkspace");
  const { rows, added, removed } = useMemo(() => sideBySide(mine, newDefault), [mine, newDefault]);

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      width={980}
      footer={
        <>
          <Button size="sm" variant="secondary" onClick={onKeepMine} loading={busy === "mine"} disabled={!!busy}>
            {t("keepMine")}
          </Button>
          <Button size="sm" variant="primary" icon="refresh" onClick={onUseDefault} loading={busy === "default"} disabled={!!busy}>
            {t("useDefault")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--fg-2)]">{t("conflictHint")}</p>
      <div className="mb-2 grid grid-cols-2 gap-3 font-mono text-[11.5px]">
        <span className="font-semibold text-[var(--fg-1)]">{t("mineCol")}</span>
        <span className="flex justify-between font-semibold text-[var(--fg-1)]">
          {t("newDefaultCol")}
          <span className="font-normal">
            <span className="text-emerald-300/90">+{added}</span> <span className="text-rose-300/90">−{removed}</span>
          </span>
        </span>
      </div>
      <SideBySideDiff rows={rows} />
    </Modal>
  );
}
