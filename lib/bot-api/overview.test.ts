// Run with `pnpm test`. The bot is mocked by stubbing global fetch, so no network is used.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { isLlamaCreditsLow } from "@/lib/llama-credits";

import { OverviewSchema, getOverview, type BotConnection } from "./index";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const BASE = { users: 3, messages: 40, knowledge_base_documents: 2 };
const CREDITS = { remaining: 1200, reserve: 500, resets_at: "2026-12-15T00:00:00", tier: "agentic" };

describe("OverviewSchema llama_credits", () => {
  it("parses a present balance", () => {
    assert.deepEqual(OverviewSchema.parse({ ...BASE, llama_credits: CREDITS }).llama_credits, CREDITS);
  });

  it("keeps remaining 0 as a real balance", () => {
    const parsed = OverviewSchema.parse({ ...BASE, llama_credits: { ...CREDITS, remaining: 0 } });
    assert.equal(parsed.llama_credits?.remaining, 0);
  });

  it("accepts a null reset date", () => {
    const parsed = OverviewSchema.parse({ ...BASE, llama_credits: { ...CREDITS, resets_at: null } });
    assert.equal(parsed.llama_credits?.resets_at, null);
  });

  it("drops only an unparseable reset date, keeping the balance", () => {
    const parsed = OverviewSchema.parse({ ...BASE, llama_credits: { ...CREDITS, resets_at: "unknown" } });
    assert.equal(parsed.llama_credits?.resets_at, null);
    assert.equal(parsed.llama_credits?.remaining, 1200);
  });

  it("keeps the balance when tier is null", () => {
    const parsed = OverviewSchema.parse({ ...BASE, llama_credits: { ...CREDITS, tier: null } });
    assert.equal(parsed.llama_credits?.remaining, 1200);
    assert.equal(parsed.llama_credits?.tier, null);
  });

  it("reads null (no key / unreadable balance) as null", () => {
    assert.equal(OverviewSchema.parse({ ...BASE, llama_credits: null }).llama_credits, null);
  });

  it("reads an absent field (older bot) as undefined", () => {
    assert.equal(OverviewSchema.parse(BASE).llama_credits, undefined);
  });

  it("drops a malformed balance without failing the rest of the overview", () => {
    const parsed = OverviewSchema.parse({ ...BASE, llama_credits: { remaining: "lots" } });
    assert.equal(parsed.llama_credits, null);
    assert.equal(parsed.users, 3);
  });

  it("still requires the totals", () => {
    assert.equal(OverviewSchema.safeParse({ llama_credits: CREDITS }).success, false);
  });
});

describe("getOverview", () => {
  it("returns the balance from /admin/overview", async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ...BASE, llama_credits: CREDITS }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;
    const conn: BotConnection = { id: "bot-ov", baseUrl: "https://bot.example/", apiKey: "secret" };
    assert.deepEqual((await getOverview(conn)).llama_credits, CREDITS);
  });
});

describe("isLlamaCreditsLow", () => {
  it("is low at or under the reserve, including 0", () => {
    assert.equal(isLlamaCreditsLow({ remaining: 500, reserve: 500 }), true);
    assert.equal(isLlamaCreditsLow({ remaining: 0, reserve: 500 }), true);
  });

  it("is not low above the reserve", () => {
    assert.equal(isLlamaCreditsLow({ remaining: 501, reserve: 500 }), false);
  });

  it("is not low when the balance is unknown", () => {
    assert.equal(isLlamaCreditsLow(null), false);
    assert.equal(isLlamaCreditsLow(undefined), false);
  });
});
