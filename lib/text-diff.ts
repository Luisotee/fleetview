/**
 * Client-safe line diffing for the prompt history side-by-side view. NO
 * server-only import — this runs in the browser. Built on jsdiff's `diffLines`.
 */
import { diffLines } from "diff";

export type DiffRowType = "same" | "add" | "del" | "mod";

/** One aligned row of the two-column diff. `null` = no line on that side. */
export type DiffRow = {
  left: string | null;
  right: string | null;
  type: DiffRowType;
};

/** Split a jsdiff chunk value into lines, dropping the single trailing newline. */
function toLines(value: string): string[] {
  const lines = value.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Align `oldText` (left) and `newText` (right) into side-by-side rows. A removed
 * chunk immediately followed by an added chunk is paired line-by-line into `mod`
 * rows (the common case of an edited line), with any overflow falling back to
 * pure `del`/`add` rows.
 */
export function buildSideBySide(oldText: string, newText: string): DiffRow[] {
  const changes = diffLines(oldText, newText);
  const rows: DiffRow[] = [];

  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];
    const lines = toLines(change.value);

    if (change.removed) {
      const next = changes[i + 1];
      if (next?.added) {
        const addLines = toLines(next.value);
        const n = Math.max(lines.length, addLines.length);
        for (let j = 0; j < n; j++) {
          const left = lines[j];
          const right = addLines[j];
          if (left !== undefined && right !== undefined) rows.push({ left, right, type: "mod" });
          else if (left !== undefined) rows.push({ left, right: null, type: "del" });
          else rows.push({ left: null, right: right ?? null, type: "add" });
        }
        i++; // consumed the paired added chunk
      } else {
        for (const left of lines) rows.push({ left, right: null, type: "del" });
      }
    } else if (change.added) {
      for (const right of lines) rows.push({ left: null, right, type: "add" });
    } else {
      for (const line of lines) rows.push({ left: line, right: line, type: "same" });
    }
  }

  return rows;
}

/** Count changed rows for a quick "+N −M" summary. `mod` counts on both sides. */
export function diffStats(rows: DiffRow[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const row of rows) {
    if (row.type === "add") added++;
    else if (row.type === "del") removed++;
    else if (row.type === "mod") {
      added++;
      removed++;
    }
  }
  return { added, removed };
}
