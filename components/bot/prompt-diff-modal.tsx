"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { useMemo } from "react";

import { Button } from "@/components/button";
import { Modal } from "@/components/modal";
import type { PromptVersion, PromptVersionAction } from "@/lib/bots-shared";
import { buildSideBySide, diffStats, type DiffRow } from "@/lib/text-diff";

type CellKind = "same" | "add" | "del" | "empty";

const CELL_BG: Record<CellKind, string> = {
  same: "transparent",
  add: "rgba(52,211,153,0.10)",
  del: "rgba(239,107,107,0.10)",
  empty: "rgba(255,255,255,0.015)",
};
const CELL_FG: Record<CellKind, string> = {
  same: "var(--fg-2)",
  add: "#86efac",
  del: "#fca5a5",
  empty: "var(--fg-3)",
};

function Cell({ sign, text, kind, border }: { sign: string; text: string; kind: CellKind; border: boolean }) {
  return (
    <div
      className="whitespace-pre-wrap break-words px-3 py-0.5"
      style={{ background: CELL_BG[kind], color: CELL_FG[kind], borderLeft: border ? "1px solid var(--line)" : undefined }}
    >
      <span className="mr-2 select-none text-[var(--fg-3)]">{sign || " "}</span>
      {text}
    </div>
  );
}

function leftCell(row: DiffRow) {
  if (row.type === "same") return { sign: " ", text: row.left ?? "", kind: "same" as const };
  if (row.type === "add") return { sign: "", text: "", kind: "empty" as const };
  return { sign: "-", text: row.left ?? "", kind: "del" as const };
}

function rightCell(row: DiffRow) {
  if (row.type === "same") return { sign: " ", text: row.right ?? "", kind: "same" as const };
  if (row.type === "del") return { sign: "", text: "", kind: "empty" as const };
  return { sign: "+", text: row.right ?? "", kind: "add" as const };
}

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
  onRestore: () => void;
  restoring: boolean;
}) {
  const t = useTranslations("Prompt");
  const common = useTranslations("Common");
  const f = useFormatter();
  const now = useNow();

  const rows = useMemo(
    () => (version ? buildSideBySide(version.content, currentContent) : []),
    [version, currentContent],
  );
  const { added, removed } = diffStats(rows);
  const identical = added === 0 && removed === 0;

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

      <div
        className="hairline overflow-auto rounded-md font-mono text-[12px] leading-[1.6]"
        style={{ background: "#0b0e14", maxHeight: "60vh" }}
      >
        <div className="grid grid-cols-2">
          {rows.map((row, i) => {
            const l = leftCell(row);
            const r = rightCell(row);
            return (
              <div key={i} className="contents">
                <Cell sign={l.sign} text={l.text} kind={l.kind} border={false} />
                <Cell sign={r.sign} text={r.text} kind={r.kind} border />
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
