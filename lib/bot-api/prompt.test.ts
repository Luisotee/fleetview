// Run with `pnpm test`. The bot is mocked by stubbing global fetch, so no network is used.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { promptCodeMismatch, sectionBaseline, wholeOverrideActive } from "@/lib/prompt-shared";
import { processValueRows, processValuesDiffer } from "@/lib/settings-shared";

import {
  BotApiError,
  EffectivePromptSchema,
  PromptSchema,
  PromptSectionsSchema,
  SettingSchema,
  getEffectivePrompt,
  getProcesses,
  getPromptSections,
  orNullOn404,
  putPromptSection,
  type BotConnection,
  type Processes,
} from "./index";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Seen = { url: string; method: string; body: string | null };

function mockBot(respond: () => Response): Seen[] {
  const seen: Seen[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), method: init?.method ?? "GET", body: (init?.body as string) ?? null });
    return respond();
  }) as typeof fetch;
  return seen;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const conn: BotConnection = { id: "bot", baseUrl: "https://bot.example", apiKey: "secret" };

const LEGACY_PROMPT = { content: "You are…", is_overridden: false, default_length: 8, updated_at: null };

const SETTING = {
  key: "deepseek_timeout_seconds",
  value: 30,
  default: 60,
  source: "override",
  hot: false,
  category: "llm",
  type: "int",
  description: "Timeout",
  choices: null,
  secret: false,
};

const SECTIONS = {
  sections: [
    {
      key: "tone",
      title: "Tom",
      default: "Be kind.",
      default_hash: "ab12cd34ef",
      override: "Be very kind.",
      override_base_hash: "0011223344",
      override_updated_at: "2026-11-20T06:00:00",
      status: "stale",
      effective: "Be kind.",
    },
    {
      key: "operator",
      title: "Operador",
      default: "",
      default_hash: "e3b0c44298",
      override: null,
      override_base_hash: null,
      override_updated_at: null,
      status: "default",
      effective: "",
    },
  ],
  whole_override: { active: false, stale: true, updated_at: "2026-06-01T10:00:00" },
};

const EFFECTIVE = {
  content: "Be kind.\n\nToday is…",
  length: 20,
  chat: "private",
  surface: "whatsapp",
  user_id: null,
  prompt_code_hash: "hash-api",
  generated_at: "2026-11-20T06:00:00",
  blocks: [
    { key: "section:tone", kind: "section", title: "Tom", content: "Be kind.", source: "code", editable: true, stale_override: true },
    { key: "hook:current_datetime", kind: "hook", title: "Data", content: "Today is…", source: "code", editable: false, stale_override: false },
  ],
};

describe("schemas stay compatible with older bots", () => {
  it("a prompt without the new fields still parses", () => {
    const p = PromptSchema.parse(LEGACY_PROMPT);
    assert.equal(p.stale, undefined);
    assert.equal(p.sections_overridden, undefined);
  });

  it("a prompt with the new fields parses them", () => {
    const p = PromptSchema.parse({ ...LEGACY_PROMPT, stale: true, sections_overridden: 2 });
    assert.equal(p.stale, true);
    assert.equal(p.sections_overridden, 2);
  });

  it("a setting without processes still parses, and one with them keeps them", () => {
    assert.equal(SettingSchema.parse(SETTING).processes, undefined);
    const s = SettingSchema.parse({
      ...SETTING,
      restart_pending: true,
      processes: [{ process: "worker", instance: "abc", value: 60, started_at: "2026-11-19T08:00:00" }],
    });
    assert.equal(s.restart_pending, true);
    assert.equal(s.processes?.[0].value, 60);
    const odd = SettingSchema.parse({
      ...SETTING,
      processes: [{ process: "api", instance: "a", value: ["x"], started_at: "2026-11-19T08:00:00" }],
    });
    assert.equal(odd.processes?.[0].value, '["x"]');
  });

  it("parses the effective prompt and the sections contract", () => {
    assert.equal(EffectivePromptSchema.parse(EFFECTIVE).blocks.length, 2);
    assert.equal(PromptSectionsSchema.parse(SECTIONS).sections[0].status, "stale");
  });

  it("reads the optional applied flag (absent on early builds)", () => {
    assert.equal(PromptSectionsSchema.parse(SECTIONS).sections[0].applied, undefined);
    const shadowed = { ...SECTIONS, sections: [{ ...SECTIONS.sections[0], applied: false }] };
    assert.equal(PromptSectionsSchema.parse(shadowed).sections[0].applied, false);
  });

  it("reads an orphan override (no code section left)", () => {
    const orphan = {
      ...SECTIONS.sections[0],
      key: "old_rules",
      default: "",
      default_hash: "",
      status: "stale",
      applied: false,
      orphan: true,
    };
    const parsed = PromptSectionsSchema.parse({ ...SECTIONS, sections: [orphan] }).sections[0];
    assert.equal(parsed.orphan, true);
    assert.equal(PromptSectionsSchema.parse(SECTIONS).sections[0].orphan, undefined);
  });

  it("rejects an unknown section status (closed by contract)", () => {
    const bad = { ...SECTIONS, sections: [{ ...SECTIONS.sections[0], status: "paused" }] };
    assert.equal(PromptSectionsSchema.safeParse(bad).success, false);
  });
});

describe("optional prompt routes", () => {
  it("read a 404 as null (older bot)", async () => {
    mockBot(() => json({ detail: "Not Found" }, 404));
    assert.equal(await orNullOn404(() => getPromptSections(conn)), null);
    assert.equal(await orNullOn404(() => getEffectivePrompt(conn)), null);
    assert.equal(await orNullOn404(() => getProcesses(conn)), null);
  });

  it("still throw on other failures", async () => {
    mockBot(() => json({ detail: "boom" }, 500));
    await assert.rejects(() => orNullOn404(() => getPromptSections(conn)), (e: unknown) => e instanceof BotApiError && e.status === 500);
  });

  it("send the effective query as chat/surface/jid", async () => {
    const seen = mockBot(() => json(EFFECTIVE));
    await getEffectivePrompt(conn, { chat: "group", surface: "telegram", jid: "-100123@telegram" });
    const url = new URL(seen[0].url);
    assert.equal(url.pathname, "/admin/prompt/effective");
    assert.equal(url.searchParams.get("chat"), "group");
    assert.equal(url.searchParams.get("surface"), "telegram");
    assert.equal(url.searchParams.get("jid"), "-100123@telegram");
    assert.equal(url.searchParams.has("user_id"), false);
  });

  it("PUT a section with its base hash, and surface a 409 as BotApiError", async () => {
    const seen = mockBot(() => json(SECTIONS));
    await putPromptSection(conn, "tone", { content: "Be warm.", base_hash: "ab12cd34ef" });
    assert.equal(seen[0].method, "PUT");
    assert.equal(new URL(seen[0].url).pathname, "/admin/prompt/sections/tone");
    assert.deepEqual(JSON.parse(seen[0].body ?? ""), { content: "Be warm.", base_hash: "ab12cd34ef" });

    mockBot(() => json({ detail: "o padrão desta seção mudou no código; recarregue" }, 409));
    await assert.rejects(
      () => putPromptSection(conn, "tone", { content: "x", base_hash: "old" }),
      (e: unknown) => e instanceof BotApiError && e.status === 409,
    );
  });
});

describe("prompt helpers", () => {
  it("a section's baseline is the saved override, else the default", () => {
    assert.equal(sectionBaseline(SECTIONS.sections[0]), "Be very kind.");
    assert.equal(sectionBaseline(SECTIONS.sections[1]), "");
  });

  it("flags a prompt-code mismatch from the bot or from a differing process", () => {
    const proc = (hash: string) => ({
      process: "worker",
      instance: "w1",
      pid: 7,
      started_at: "2026-11-20T05:00:00",
      last_seen_at: "2026-11-20T06:00:00",
      prompt_code_hash: hash,
    });
    const live = (mismatch: boolean, ...hashes: string[]): Processes => ({
      processes: hashes.map(proc),
      prompt_code_mismatch: mismatch,
    });
    assert.equal(promptCodeMismatch("hash-api", null), false);
    assert.equal(promptCodeMismatch("hash-api", live(false, "hash-api")), false);
    assert.equal(promptCodeMismatch("hash-api", live(false, "hash-old")), true);
    assert.equal(promptCodeMismatch("hash-api", live(true, "hash-api")), true);
  });
});

describe("per-process setting values", () => {
  const api = { process: "api", instance: "a1", value: 30, started_at: "2026-11-20T06:00:00" };
  const worker = { process: "worker", instance: "w1", value: 60, started_at: "2026-11-19T08:00:00" };

  it("marks the process that started before the change as stale", () => {
    const rows = processValueRows([worker, api]);
    assert.deepEqual(
      rows.map((r) => [r.process, r.stale]),
      [
        ["api", false],
        ["worker", true],
      ],
    );
    assert.equal(processValuesDiffer([worker, api]), true);
  });

  it("agreeing processes and no heartbeats are not stale", () => {
    assert.equal(processValuesDiffer([api, { ...worker, value: 30 }]), false);
    assert.deepEqual(processValueRows([]), []);
    assert.deepEqual(processValueRows(undefined), []);
  });

  it("a hot, non-secret setting compares with its own value, not the newest process", () => {
    // The worker (older) already has the new value 60; the api (newer) hasn't re-read yet.
    const stale = (setting: { value: number; hot: boolean; secret: boolean }) =>
      processValueRows([worker, api], setting).map((r) => [r.process, r.stale]);
    assert.deepEqual(stale({ value: 60, hot: true, secret: false }), [
      ["api", true],
      ["worker", false],
    ]);
    // Restart-only or secret: the setting's value isn't the truth, the newest process is.
    assert.deepEqual(stale({ value: 60, hot: false, secret: false }), [
      ["api", false],
      ["worker", true],
    ]);
    assert.deepEqual(stale({ value: 60, hot: true, secret: true }), [
      ["api", false],
      ["worker", true],
    ]);
  });
});

describe("whole override from the legacy prompt answer", () => {
  it("is not active while section overrides apply, even though is_overridden is true", () => {
    assert.equal(wholeOverrideActive({ is_overridden: true, sections_overridden: 2 }), false);
  });
  it("follows is_overridden when no section applies, or on older bots", () => {
    assert.equal(wholeOverrideActive({ is_overridden: true, sections_overridden: 0 }), true);
    assert.equal(wholeOverrideActive({ is_overridden: false, sections_overridden: 0 }), false);
    assert.equal(wholeOverrideActive({ is_overridden: true }), true);
    assert.equal(wholeOverrideActive({ is_overridden: false }), false);
  });
});
