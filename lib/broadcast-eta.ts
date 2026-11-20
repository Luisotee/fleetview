/**
 * Client-safe helpers for broadcast times (no server-only import): the "next message"
 * line of a running broadcast and the bot's time zone the tab renders in.
 */
import type { Broadcast, BroadcastPlatform } from "@/lib/bot-api/schemas";
import { parseBotDate } from "@/lib/utils";

/** Wait reasons the UI has a label for; anything else is shown raw. */
export const KNOWN_WAIT_REASONS = [
  "send_window",
  "daily_cap",
  "timelock",
  "batch_pause",
  "delay",
  "disconnected",
] as const;

export type LaneEta = { platform: BroadcastPlatform; at: Date; reason: string | null };

/**
 * The lanes of a running broadcast that are waiting, with when their next message is due.
 * Empty for any other status, and for lanes that are sending right now (both fields null).
 */
export function laneEtas(b: Pick<Broadcast, "status" | "per_platform">): LaneEta[] {
  if (b.status !== "running") return [];
  return b.per_platform.flatMap((p) =>
    p.next_send_at ? [{ platform: p.platform, at: parseBotDate(p.next_send_at), reason: p.waiting_for ?? null }] : [],
  );
}

/** True for an IANA zone this runtime knows (the bot setting is free text). */
export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The zone to render bot times in: the first valid candidate, else UTC. */
export function pickTimeZone(...candidates: (string | null | undefined)[]): string {
  return candidates.find(isValidTimeZone) ?? "UTC";
}

/** Calendar day of `d` in `timeZone`, as YYYY-MM-DD. */
function dayKey(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** True when both instants fall on the same calendar day in `timeZone`. */
export function sameDay(a: Date, b: Date, timeZone: string): boolean {
  return dayKey(a, timeZone) === dayKey(b, timeZone);
}
