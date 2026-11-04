// Run with `pnpm test`. The bot is mocked by stubbing global fetch, so no network is used.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { toContactLinks } from "@/lib/contact-links";

import { BotUnreachableError, ContactSchema, getContact, tryBot, type BotConnection } from "./index";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Seen = { url: string; headers: Headers };

function mockBot(respond: () => Response | Promise<Response>): Seen[] {
  const seen: Seen[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), headers: new Headers(init?.headers) });
    return respond();
  }) as typeof fetch;
  return seen;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// getContact is React-cache()d per connection object, so each test gets a fresh one.
let n = 0;
const conn = (): BotConnection => ({ id: `bot-${++n}`, baseUrl: "https://bot.example/", apiKey: "secret" });

const FULL = {
  whatsapp: { number: "5561999999999", url: "https://wa.me/5561999999999" },
  telegram: { username: "curupira_bot", url: "https://t.me/curupira_bot" },
};

describe("ContactSchema", () => {
  it("accepts both channels and strips unknown fields", () => {
    const parsed = ContactSchema.parse({
      ...FULL,
      whatsapp: { ...FULL.whatsapp, display: "+55 61 99999-9999" },
      instagram: { handle: "x" },
    });
    assert.deepEqual(parsed, FULL);
  });

  it("reads null and missing channels as null", () => {
    assert.deepEqual(ContactSchema.parse({ whatsapp: null }), { whatsapp: null, telegram: null });
  });

  it("normalizes a +-prefixed number and an @-prefixed username", () => {
    const parsed = ContactSchema.parse({
      whatsapp: { number: "+55 (61) 99999-9999", url: FULL.whatsapp.url },
      telegram: { username: "@curupira_bot", url: FULL.telegram.url },
    });
    assert.deepEqual(parsed, FULL);
    assert.deepEqual(
      toContactLinks(parsed).map((l) => l.handle),
      ["+5561999999999", "@curupira_bot"],
    );
  });

  it("drops a channel whose handle is empty after normalizing, keeping the other", () => {
    assert.deepEqual(
      ContactSchema.parse({
        whatsapp: { number: "+", url: FULL.whatsapp.url },
        telegram: FULL.telegram,
      }),
      { whatsapp: null, telegram: FULL.telegram },
    );
    assert.deepEqual(
      ContactSchema.parse({
        whatsapp: { number: "", url: FULL.whatsapp.url },
        telegram: { username: "@", url: FULL.telegram.url },
      }),
      { whatsapp: null, telegram: null },
    );
  });

  it("rejects non-http urls", () => {
    const bad = { whatsapp: { number: "1", url: "javascript:alert(1)" }, telegram: null };
    assert.equal(ContactSchema.safeParse(bad).success, false);
  });
});

describe("getContact", () => {
  it("GETs /contact without the API key and parses the body", async () => {
    const seen = mockBot(() => json(FULL));
    assert.deepEqual(await getContact(conn()), FULL);
    assert.equal(seen[0].url, "https://bot.example/contact");
    assert.equal(seen[0].headers.get("X-API-Key"), null);
  });

  it("returns null when the bot predates the route (404)", async () => {
    mockBot(() => json({ detail: "Not Found" }, 404));
    assert.equal(await getContact(conn()), null);
  });

  it("throws on an unreachable bot, which tryBot turns into a failure", async () => {
    mockBot(() => {
      throw new TypeError("fetch failed");
    });
    await assert.rejects(getContact(conn()), BotUnreachableError);
    const res = await tryBot(() => getContact(conn()));
    assert.equal(res.ok, false);
  });

  it("fails a malformed body instead of rendering it", async () => {
    mockBot(() => json({ whatsapp: { number: 5561 } }));
    const res = await tryBot(() => getContact(conn()));
    assert.equal(res.ok, false);
  });
});

describe("toContactLinks", () => {
  it("builds one link per available channel", () => {
    assert.deepEqual(toContactLinks(FULL), [
      { channel: "whatsapp", url: "https://wa.me/5561999999999", handle: "+5561999999999" },
      { channel: "telegram", url: "https://t.me/curupira_bot", handle: "@curupira_bot" },
    ]);
  });

  it("hides null channels and an unknown contact", () => {
    assert.deepEqual(toContactLinks({ whatsapp: null, telegram: FULL.telegram }).map((l) => l.channel), [
      "telegram",
    ]);
    assert.deepEqual(toContactLinks(null), []);
  });
});
