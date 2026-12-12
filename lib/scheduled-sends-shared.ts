/**
 * Client-safe scheduled-send helpers (no server-only import): the editor's form state, its
 * conversion to the bot's fields, and the Zod schema the Server Actions validate with.
 * Every Zod message is a key under the `Errors` namespace.
 */
import { z } from "zod";

import {
  BroadcastPlatformSchema,
  SCHEDULED_SEND_LIMITS,
  ScheduledSendAudienceSchema,
  ScheduledSendContentTypeSchema,
  ScheduledSendScheduleKindSchema,
  type BroadcastPlatform,
  type ScheduledSend,
  type ScheduledSendAudience,
  type ScheduledSendContentType,
  type ScheduledSendScheduleKind,
} from "@/lib/bot-api/schemas";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RUN_AT_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

export const ScheduleInputSchema = z
  .object({
    kind: ScheduledSendScheduleKindSchema,
    run_at: z.string().optional(),
    time: z.string().optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    day_of_month: z.number().int().optional(),
  })
  .superRefine((s, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    if (s.weekdays && new Set(s.weekdays).size !== s.weekdays.length) issue("scheduleWeekdaysRequired");
    if (s.kind === "once") {
      if (!s.run_at || !RUN_AT_RE.test(s.run_at)) issue("scheduleDateInvalid");
      return;
    }
    if (!s.time || !TIME_RE.test(s.time)) issue("scheduleTimeInvalid");
    if (s.kind === "weekly") {
      const days = s.weekdays ?? [];
      if (days.length === 0 || new Set(days).size !== days.length) issue("scheduleWeekdaysRequired");
    }
    if (s.kind === "monthly" && !(s.day_of_month && s.day_of_month >= 1 && s.day_of_month <= 28)) {
      issue("scheduleDayInvalid");
    }
  });

/** The fields a create / edit sends (validated in the Server Action, mirrored by the bot). */
export const ScheduledSendInputSchema = z
  .object({
    name: z.string().trim().min(1, "nameRequired").max(SCHEDULED_SEND_LIMITS.name, "nameTooLong"),
    content_type: ScheduledSendContentTypeSchema,
    content: z.string().trim().min(1, "contentRequired").max(SCHEDULED_SEND_LIMITS.text, "contentTooLong"),
    audience: ScheduledSendAudienceSchema,
    chat_jids: z
      .array(z.string().trim().min(1).max(200))
      .max(SCHEDULED_SEND_LIMITS.chatJids, "tooManyChats")
      .nullable(),
    regions: z
      .array(z.string().trim().min(1).max(200))
      .max(SCHEDULED_SEND_LIMITS.regions, "tooManyRegions")
      .nullable(),
    platforms: z.array(BroadcastPlatformSchema).min(1).max(3).nullable(),
    schedule: ScheduleInputSchema,
  })
  .superRefine((f, ctx) => {
    for (const [field, arr] of [
      ["chat_jids", f.chat_jids],
      ["regions", f.regions],
      ["platforms", f.platforms],
    ] as const) {
      if (arr && new Set(arr).size !== arr.length) {
        ctx.addIssue({ code: "custom", message: "invalidInput", path: [field] });
      }
    }
    if (f.content_type === "prompt" && f.content.length > SCHEDULED_SEND_LIMITS.prompt) {
      ctx.addIssue({ code: "custom", message: "promptTooLong", path: ["content"] });
    }
    if (f.audience === "chats" && (!f.chat_jids || f.chat_jids.length === 0)) {
      ctx.addIssue({ code: "custom", message: "chatsRequired", path: ["chat_jids"] });
    }
    if (f.audience !== "chats" && f.chat_jids) {
      ctx.addIssue({ code: "custom", message: "invalidInput", path: ["chat_jids"] });
    }
  });
export type ScheduledSendInput = z.infer<typeof ScheduledSendInputSchema>;

/** The editor's state: one field per control, all strings/arrays so inputs stay controlled. */
export type ScheduledSendForm = {
  name: string;
  contentType: ScheduledSendContentType;
  content: string;
  kind: ScheduledSendScheduleKind;
  /** YYYY-MM-DD (once only), in the send's zone. */
  date: string;
  /** HH:MM, 24 h. */
  time: string;
  weekdays: number[];
  dayOfMonth: number;
  audience: ScheduledSendAudience;
  /** One chat id per line (audience "chats"). */
  chatJids: string;
  regions: string[];
  /** Empty = every client reachable at run time. */
  platforms: BroadcastPlatform[];
};

export function emptyForm(): ScheduledSendForm {
  return {
    name: "",
    contentType: "text",
    content: "",
    kind: "weekly",
    date: "",
    time: "08:00",
    weekdays: [1],
    dayOfMonth: 1,
    audience: "private",
    chatJids: "",
    regions: [],
    platforms: [],
  };
}

/** Seed the editor from a saved send. */
export function formFromSend(send: ScheduledSend): ScheduledSendForm {
  const s = send.schedule;
  const runAt = s.run_at ?? "";
  return {
    name: send.name,
    contentType: send.content_type,
    content: send.content,
    kind: s.kind,
    date: runAt.slice(0, 10),
    time: s.kind === "once" ? runAt.slice(11, 16) || "08:00" : (s.time ?? "08:00"),
    weekdays: s.weekdays ?? [1],
    dayOfMonth: s.day_of_month ?? 1,
    audience: send.audience,
    chatJids: (send.chat_jids ?? []).join("\n"),
    regions: send.regions ?? [],
    platforms: send.platforms ?? [],
  };
}

/** Split pasted chat ids (newlines, commas or spaces), trimmed and de-duplicated in order. */
export function parseChatJids(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}

/** The bot's fields for a form (validated later by ScheduledSendInputSchema). */
export function inputFromForm(form: ScheduledSendForm): ScheduledSendInput {
  const schedule: ScheduledSendInput["schedule"] =
    form.kind === "once"
      ? { kind: "once", run_at: DATE_RE.test(form.date) ? `${form.date}T${form.time}:00` : "" }
      : form.kind === "daily"
        ? { kind: "daily", time: form.time }
        : form.kind === "weekly"
          ? { kind: "weekly", time: form.time, weekdays: [...form.weekdays].sort((a, b) => a - b) }
          : { kind: "monthly", time: form.time, day_of_month: form.dayOfMonth };
  return {
    name: form.name.trim(),
    content_type: form.contentType,
    content: form.content.trim(),
    audience: form.audience,
    chat_jids: form.audience === "chats" ? parseChatJids(form.chatJids) : null,
    regions: form.regions.length > 0 ? form.regions : null,
    platforms: form.platforms.length > 0 ? form.platforms : null,
    schedule,
  };
}

export const SCHEDULED_SEND_FIELD_KEYS = [
  "name",
  "content_type",
  "content",
  "audience",
  "chat_jids",
  "regions",
  "platforms",
  "schedule",
] as const satisfies readonly (keyof ScheduledSendInput)[];
export type ScheduledSendFieldKey = (typeof SCHEDULED_SEND_FIELD_KEYS)[number];
export const ScheduledSendFieldKeySchema = z.enum(SCHEDULED_SEND_FIELD_KEYS);

/**
 * The fields an edit of a saved send changes, comparing the bot fields of the form the editor
 * opened with (`before`, from `formFromSend`) and the current one. An edit PATCHes and a
 * preview overrides only these, because the bot treats any `schedule` it receives as new:
 * a PATCH moves the send into the bot's CURRENT zone, and a preview compiles it afresh (a
 * one-time send in the past then fails with "run_at is in the past").
 */
export function changedFields(before: ScheduledSendInput, after: ScheduledSendInput): ScheduledSendFieldKey[] {
  return SCHEDULED_SEND_FIELD_KEYS.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
}

/** Only the given fields of an input (what a PATCH or a preview override sends). */
export function pickFields(input: ScheduledSendInput, keys: readonly ScheduledSendFieldKey[]): Partial<ScheduledSendInput> {
  return Object.fromEntries(keys.map((k) => [k, input[k]])) as Partial<ScheduledSendInput>;
}

/** The first Errors key a form fails on, or null when it is valid. */
export function formError(form: ScheduledSendForm): string | null {
  const parsed = ScheduledSendInputSchema.safeParse(inputFromForm(form));
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? "invalidInput");
}

/** True while a run still works (the tab polls these). */
export function isRunActive(status: string): boolean {
  return status === "preparing" || status === "delivering";
}

/**
 * A UTC date that falls on the given weekday (0 = Sunday, cron numbering), to format a
 * weekday name with Intl (`{ weekday, timeZone: "UTC" }`). 2026-11-01 is a Sunday.
 */
export function weekdayDate(sundayBased: number): Date {
  return new Date(Date.UTC(2026, 10, 1 + (((sundayBased % 7) + 7) % 7)));
}
