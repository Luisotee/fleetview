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

/**
 * Whether a WHOLE-prompt override is in force, from the legacy `GET /admin/prompt` answer.
 * On sections-aware bots `is_overridden` is also true when only section overrides apply
 * (`sections_overridden > 0`), and applied sections are always empty while a whole override
 * is active, so a positive count means "no whole override". Older bots have no count and
 * `is_overridden` already means the whole override. Prompt versions record THIS, so a
 * restore never PUTs the composed section text back as a whole override (which would shadow
 * every later section edit).
 */
export function wholeOverrideActive(prompt: { is_overridden: boolean; sections_overridden?: number | null }): boolean {
  return (prompt.sections_overridden ?? 0) > 0 ? false : prompt.is_overridden;
}
