// Run with `pnpm test`. The bot is mocked by stubbing global fetch, so no network is used.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  ScheduledSendInputSchema,
  changedFields,
  emptyForm,
  formError,
  formFromSend,
  inputFromForm,
  isRunActive,
  parseChatJids,
  pickFields,
  weekdayDate,
} from "@/lib/scheduled-sends-shared";

import {
  BroadcastSchema,
  ScheduledSendPreviewSchema,
  ScheduledSendRunDetailSchema,
  ScheduledSendSchema,
  ScheduledSendsResponseSchema,
  createScheduledSend,
  previewScheduledSend,
  type BotConnection,
} from "./index";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const conn: BotConnection = { id: "bot", baseUrl: "https://bot.example", apiKey: "secret" };

const counts = { total: 10, pending: 0, sent: 8, failed: 1, skipped: 1 };
const RUN = {
  id: "r1",
  scheduled_send_id: "s1",
  scheduled_for: "2026-11-23T11:00:00",
  trigger: "schedule",
  status: "completed",
  error: null,
  broadcast_id: "b1",
  counts,
  created_at: "2026-11-23T11:00:01",
  started_at: "2026-11-23T11:02:00",
  finished_at: "2026-11-23T12:30:00",
};
const SEND = {
  id: "s1",
  number: 3,
  name: "Preços da semana",
  content_type: "prompt",
  content: "Resuma os preços em {regiao}.",
  audience: "groups",
  chat_jids: null,
  regions: ["Portel"],
  platforms: null,
  // Stored without nulls (model_dump(exclude_none=True)).
  schedule: { kind: "weekly", time: "08:00", weekdays: [1] },
  timezone: "America/Sao_Paulo",
  schedule_description: "às segundas às 08:00",
  status: "active",
  next_run_at: "2026-11-30T11:00:00",
  last_run: RUN,
  created_by: "Ana",
  created_at: "2026-11-20T06:00:00",
  updated_at: "2026-11-20T06:00:00",
};
const RECAP = {
  enabled: true,
  weekday: 0,
  hour: 8,
  minute: 0,
  timezone: "America/Sao_Paulo",
  default_prompt: "…",
  groups: 12,
  subscribers: 40,
};

describe("scheduled-send schemas", () => {
  it("parse the list answer, with and without regions/timezone", () => {
    const base = { scheduled_sends: [SEND], total: 1, limit: 20, offset: 0, weekly_recap: RECAP };
    assert.equal(ScheduledSendsResponseSchema.parse(base).regions, undefined);
    const full = ScheduledSendsResponseSchema.parse({ ...base, regions: ["Portel"], timezone: "America/Sao_Paulo" });
    assert.deepEqual(full.regions, ["Portel"]);
    assert.equal(full.scheduled_sends[0].schedule.kind, "weekly");
  });

  it("parse region_filter when the bot sends it, and leave it absent on older builds", () => {
    const base = { scheduled_sends: [], total: 0, limit: 20, offset: 0, weekly_recap: RECAP, regions: [] };
    assert.equal(ScheduledSendsResponseSchema.parse({ ...base, region_filter: false }).region_filter, false);
    assert.equal(ScheduledSendsResponseSchema.parse({ ...base, region_filter: true }).region_filter, true);
    assert.equal(ScheduledSendsResponseSchema.parse(base).region_filter, undefined);
  });

  it("parse every schedule kind as stored", () => {
    for (const schedule of [
      { kind: "once", run_at: "2026-12-01T09:00:00" },
      { kind: "daily", time: "07:30" },
      { kind: "weekly", time: "08:00", weekdays: [0, 3] },
      { kind: "monthly", time: "08:00", day_of_month: 28 },
    ]) {
      assert.equal(ScheduledSendSchema.safeParse({ ...SEND, schedule }).success, true, schedule.kind);
    }
  });

  it("reject an unknown status (closed by contract) but keep an unknown run error", () => {
    assert.equal(ScheduledSendSchema.safeParse({ ...SEND, status: "archived" }).success, false);
    const run = ScheduledSendRunDetailSchema.parse({ ...RUN, error: "new_code", texts: [] });
    assert.equal(run.error, "new_code");
  });

  it("parse a run detail with per-region texts", () => {
    const run = ScheduledSendRunDetailSchema.parse({
      ...RUN,
      texts: [
        { region: "Portel", chat_type: "group", text: "Olá", error: null },
        { region: null, chat_type: "private", text: null, error: "generation_failed" },
      ],
    });
    assert.equal(run.texts.length, 2);
  });

  it("parse a preview with and without a sample", () => {
    const preview = {
      audience: "chats",
      platforms: ["baileys"],
      total_recipients: 2,
      per_platform: [{ platform: "baileys", recipients: 2, skipped_cloud_window: 0 }],
      opted_out: 0,
      not_whitelisted: 0,
      no_selected_platform: 0,
      skipped_cloud_window: 0,
      skipped_unknown_client: 0,
      skipped_duplicate: 0,
      estimated_baileys_seconds: 80,
      unknown_chats: 1,
      opted_out_campaign: 0,
      private_region_unresolved: 0,
      estimated_agent_runs: 1,
      agent_runs_upper_bound: false,
      next_runs: ["2026-11-30T11:00:00"],
      warnings: ["exceeds_period", "brand_new_warning"],
      sample: null,
    };
    assert.equal(ScheduledSendPreviewSchema.parse(preview).sample, null);
    const sample = { region: "Portel", chat_type: "group", text: "Olá", error: null, prompt: "…" };
    assert.equal(ScheduledSendPreviewSchema.parse({ ...preview, sample }).sample?.text, "Olá");
  });

  it("a broadcast reads its owning run, and an older broadcast still parses", () => {
    const b = {
      id: "b1",
      text: "x",
      footer: "",
      audience: "all",
      platforms: ["baileys"],
      status: "queued",
      pause_reason: null,
      created_at: "2026-11-20T06:00:00",
      started_at: null,
      finished_at: null,
      counts,
      per_platform: [],
    };
    assert.equal(BroadcastSchema.parse(b).scheduled_send_id, undefined);
    assert.equal(BroadcastSchema.parse({ ...b, scheduled_send_id: "s1", scheduled_send_run_id: "r1" }).scheduled_send_id, "s1");
  });
});

describe("scheduled-send calls", () => {
  it("create sends the idempotency key; preview with generate gets the long timeout path", async () => {
    const seen: { url: string; body: string }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ url: String(input), body: String(init?.body) });
      return String(input).endsWith("/preview")
        ? json({ ...{ audience: "groups", platforms: [], total_recipients: 0, per_platform: [] }, opted_out: 0, not_whitelisted: 0, no_selected_platform: 0, skipped_cloud_window: 0, estimated_baileys_seconds: 0 })
        : json(SEND, 201);
    }) as typeof fetch;
    await createScheduledSend(conn, { ...inputFromForm(formFromSend(ScheduledSendSchema.parse(SEND))), idempotency_key: "k-1" });
    assert.equal(new URL(seen[0].url).pathname, "/admin/scheduled-sends");
    assert.equal(JSON.parse(seen[0].body).idempotency_key, "k-1");
    await previewScheduledSend(conn, { scheduled_send_id: "s1", generate: true, sample_region: "Portel" });
    assert.equal(JSON.parse(seen[1].body).generate, true);
  });
});

describe("scheduled-send form", () => {
  it("round-trips a saved send through the form", () => {
    const send = ScheduledSendSchema.parse(SEND);
    const input = inputFromForm(formFromSend(send));
    assert.deepEqual(input.schedule, { kind: "weekly", time: "08:00", weekdays: [1] });
    assert.deepEqual(input.regions, ["Portel"]);
    assert.equal(input.chat_jids, null);
    assert.equal(input.platforms, null);
    assert.equal(ScheduledSendInputSchema.safeParse(input).success, true);
  });

  it("builds a once schedule as a naive local datetime", () => {
    const form = { ...emptyForm(), name: "x", content: "y", kind: "once" as const, date: "2026-12-01", time: "09:30" };
    assert.deepEqual(inputFromForm(form).schedule, { kind: "once", run_at: "2026-12-01T09:30:00" });
    assert.equal(formError({ ...form, date: "" }), "scheduleDateInvalid");
  });

  it("reports the first problem as an Errors key", () => {
    const ok = { ...emptyForm(), name: "Aviso", content: "Olá" };
    assert.equal(formError(ok), null);
    assert.equal(formError({ ...ok, name: " " }), "nameRequired");
    assert.equal(formError({ ...ok, weekdays: [] }), "scheduleWeekdaysRequired");
    assert.equal(formError({ ...ok, time: "25:00" }), "scheduleTimeInvalid");
    assert.equal(formError({ ...ok, kind: "monthly", dayOfMonth: 31 }), "scheduleDayInvalid");
    assert.equal(formError({ ...ok, contentType: "prompt", content: "x".repeat(2001) }), "promptTooLong");
    assert.equal(formError({ ...ok, contentType: "text", content: "x".repeat(2001) }), null);
    assert.equal(formError({ ...ok, audience: "chats", chatJids: "  " }), "chatsRequired");
  });

  it("parses pasted chat ids", () => {
    assert.deepEqual(parseChatJids("a@s.whatsapp.net\nb@g.us, a@s.whatsapp.net  c@lid\n"), [
      "a@s.whatsapp.net",
      "b@g.us",
      "c@lid",
    ]);
  });

  it("weekday dates and active runs", () => {
    assert.equal(weekdayDate(0).getUTCDay(), 0);
    assert.equal(weekdayDate(6).getUTCDay(), 6);
    assert.equal(isRunActive("preparing"), true);
    assert.equal(isRunActive("delivering"), true);
    assert.equal(isRunActive("completed"), false);
  });
});

describe("scheduled-send edits send only what changed", () => {
  const send = ScheduledSendSchema.parse(SEND);
  const before = inputFromForm(formFromSend(send));

  it("an unchanged send has no changed fields (preview goes by id, PATCH is skipped)", () => {
    assert.deepEqual(changedFields(before, inputFromForm(formFromSend(send))), []);
    // A finished one-time send in the past, too: its schedule must not be re-sent.
    const once = ScheduledSendSchema.parse({
      ...SEND,
      status: "finished",
      schedule: { kind: "once", run_at: "2026-01-05T09:00:00" },
    });
    const b = inputFromForm(formFromSend(once));
    assert.deepEqual(changedFields(b, inputFromForm(formFromSend(once))), []);
  });

  it("a rename leaves the schedule out, so the bot keeps the send's own zone", () => {
    const form = { ...formFromSend(send), name: "Preços (novo)" };
    const changed = changedFields(before, inputFromForm(form));
    assert.deepEqual(changed, ["name"]);
    assert.deepEqual(pickFields(inputFromForm(form), changed), { name: "Preços (novo)" });
  });

  it("a schedule or audience change carries the fields it touches", () => {
    const later = { ...formFromSend(send), time: "09:00" };
    assert.deepEqual(changedFields(before, inputFromForm(later)), ["schedule"]);
    const chats = { ...formFromSend(send), audience: "chats" as const, chatJids: "a@g.us" };
    assert.deepEqual(changedFields(before, inputFromForm(chats)), ["audience", "chat_jids"]);
    // Weekday order alone isn't a change (the form sorts them).
    const twoDays = (days: number[]) => inputFromForm({ ...formFromSend(send), weekdays: days });
    assert.deepEqual(changedFields(twoDays([1, 3]), twoDays([3, 1])), []);
  });
});
