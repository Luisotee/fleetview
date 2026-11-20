// Run with `pnpm test`.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BroadcastSchema } from "@/lib/bot-api/schemas";
import { isValidTimeZone, laneEtas, pickTimeZone, sameDay } from "@/lib/broadcast-eta";
import { settingString } from "@/lib/settings-shared";

const counts = { total: 34, pending: 34, sent: 0, failed: 0, skipped: 0 };
const base = {
  id: "b1",
  text: "Olá",
  footer: "",
  audience: "all",
  platforms: ["baileys", "cloud"],
  status: "running",
  pause_reason: null,
  created_at: "2026-11-19T11:45:00",
  started_at: "2026-11-19T11:45:02",
  finished_at: null,
  counts,
};

describe("broadcast ETA", () => {
  it("an older bot without the lane fields still parses and shows nothing", () => {
    const b = BroadcastSchema.parse({ ...base, per_platform: [{ ...counts, platform: "baileys" }] });
    assert.deepEqual(laneEtas(b), []);
  });

  it("lists only waiting lanes of a running broadcast, as UTC instants", () => {
    const b = BroadcastSchema.parse({
      ...base,
      per_platform: [
        { ...counts, platform: "baileys", next_send_at: "2026-11-19T12:00:00", waiting_for: "send_window" },
        { ...counts, platform: "cloud", next_send_at: null, waiting_for: null },
      ],
    });
    const etas = laneEtas(b);
    assert.equal(etas.length, 1);
    assert.equal(etas[0].platform, "baileys");
    assert.equal(etas[0].at.toISOString(), "2026-11-19T12:00:00.000Z");
    assert.equal(etas[0].reason, "send_window");
    assert.deepEqual(laneEtas({ ...b, status: "paused" }), []);
  });

  it("keeps an unknown wait reason instead of failing the list", () => {
    const parsed = BroadcastSchema.safeParse({
      ...base,
      per_platform: [{ ...counts, platform: "baileys", next_send_at: "2026-11-19T12:00:00", waiting_for: "quiet_hours" }],
    });
    assert.equal(parsed.success, true);
    assert.equal(parsed.success && laneEtas(parsed.data)[0].reason, "quiet_hours");
  });
});

describe("bot time zone", () => {
  it("validates IANA names and falls back to UTC", () => {
    assert.equal(isValidTimeZone("America/Sao_Paulo"), true);
    assert.equal(isValidTimeZone("Mars/Base"), false);
    assert.equal(isValidTimeZone(""), false);
    assert.equal(pickTimeZone(null, "Nope/Zone", "America/Sao_Paulo"), "America/Sao_Paulo");
    assert.equal(pickTimeZone(undefined, ""), "UTC");
  });

  it("compares calendar days in the bot's zone, not UTC", () => {
    // 02:00 UTC on the 20th is still the 19th in São Paulo (UTC-3).
    const late = new Date("2026-11-20T02:00:00Z");
    const evening = new Date("2026-11-19T22:00:00Z");
    assert.equal(sameDay(late, evening, "America/Sao_Paulo"), true);
    assert.equal(sameDay(late, evening, "UTC"), false);
  });

  it("reads a string setting", () => {
    const settings = [
      { key: "broadcast_timezone", value: " America/Sao_Paulo " },
      { key: "bot_timezone", value: "" },
      { key: "n", value: 3 },
    ];
    assert.equal(settingString(settings, "broadcast_timezone"), "America/Sao_Paulo");
    assert.equal(settingString(settings, "bot_timezone"), null);
    assert.equal(settingString(settings, "n"), null);
    assert.equal(settingString(settings, "missing"), null);
  });
});
