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
 * Per-process values of one setting, with the stale ones marked, sorted by process name,
 * then instance. The reference value is the setting's own `value` when it is the truth: a hot,
 * non-secret setting, whose `value` is the stored override (or default) that every process
 * picks up on its next heartbeat. Otherwise (restart-only, where `value` is only what the api
 * process booted with, or a masked secret) the process that started most recently read the
 * current value, so it is the reference.
 */
export function processValueRows(
  processes: SettingProcessValue[] | undefined,
  setting?: { value: SettingValue; hot: boolean; secret: boolean },
): ProcessValueRow[] {
  if (!processes || processes.length === 0) return [];
  const reference =
    setting && setting.hot && !setting.secret
      ? setting.value
      : processes.reduce((a, b) => (parseBotDate(b.started_at) > parseBotDate(a.started_at) ? b : a)).value;
  const secret = setting?.secret === true;
  return processes
    .map((p) => ({ ...p, value: secret ? "********" : p.value, stale: secret ? false : !same(p.value, reference) }))
    .sort((a, b) => a.process.localeCompare(b.process) || a.instance.localeCompare(b.instance));
}

/** True when the live processes don't all hold the same value. */
export function processValuesDiffer(processes: SettingProcessValue[] | undefined): boolean {
  if (!processes || processes.length === 0) return false;
  return processes.some((p) => !same(p.value, processes[0].value));
}

/** A string setting's value from /admin/settings, or null when absent or not a string. */
export function settingString(settings: { key: string; value: SettingValue }[], key: string): string | null {
  const value = settings.find((s) => s.key === key)?.value;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
