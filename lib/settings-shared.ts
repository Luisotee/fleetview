/**
 * Client-safe settings helpers (no server-only import), shared by the Settings tab and
 * its tests.
 */
import type { SettingProcessValue, SettingValue } from "@/lib/bot-api/schemas";
import { parseBotDate } from "@/lib/utils";

export type ProcessValueRow = SettingProcessValue & {
  /** This process still runs an older value: it started before the change and needs a restart. */
  stale: boolean;
};

const same = (a: SettingValue, b: SettingValue) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Per-process values of one setting, with the stale ones marked. The bot reports
 * `restart_pending` when live processes disagree on a restart-only setting, and the process
 * that started most recently is the one that read the current value, so every process whose
 * value differs from it is stale. Sorted by process name, then instance.
 */
export function processValueRows(processes: SettingProcessValue[] | undefined): ProcessValueRow[] {
  if (!processes || processes.length === 0) return [];
  const newest = processes.reduce((a, b) => (parseBotDate(b.started_at) > parseBotDate(a.started_at) ? b : a));
  return processes
    .map((p) => ({ ...p, stale: !same(p.value, newest.value) }))
    .sort((a, b) => a.process.localeCompare(b.process) || a.instance.localeCompare(b.instance));
}

/** True when the live processes don't all hold the same value. */
export function processValuesDiffer(processes: SettingProcessValue[] | undefined): boolean {
  return processValueRows(processes).some((r) => r.stale);
}

/** A string setting's value from /admin/settings, or null when absent or not a string. */
export function settingString(settings: { key: string; value: SettingValue }[], key: string): string | null {
  const value = settings.find((s) => s.key === key)?.value;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
