/**
 * Client-safe prompt helpers (no server-only import), shared by the Prompt workspace
 * and its tests.
 */
import type { Processes, PromptSection } from "@/lib/bot-api/schemas";

/**
 * True when the model may not be getting what the effective view shows: the bot itself says
 * its live processes run different prompt code, or one of them differs from the api process
 * that rendered the view (`renderedHash`). No heartbeat data (older bot, Redis down) → false.
 */
export function promptCodeMismatch(renderedHash: string, processes: Processes | null): boolean {
  if (!processes) return false;
  return processes.prompt_code_mismatch || processes.processes.some((p) => p.prompt_code_hash !== renderedHash);
}

/**
 * The text a section editor starts from and compares against for "unsaved": the operator's
 * saved override when there is one (kept even when stale, so it's never lost from view),
 * else the code default.
 */
export function sectionBaseline(section: Pick<PromptSection, "override" | "default">): string {
  return section.override ?? section.default;
}
