"use client";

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

/** Rows + counts for a side-by-side diff of `oldText` (left) against `newText` (right). */
export function sideBySide(oldText: string, newText: string): { rows: DiffRow[]; added: number; removed: number } {
  const rows = buildSideBySide(oldText, newText);
  return { rows, ...diffStats(rows) };
}

/** The two-column diff grid used by the prompt history and the section conflict modals. */
export function SideBySideDiff({ rows }: { rows: DiffRow[] }) {
  return (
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
  );
}
