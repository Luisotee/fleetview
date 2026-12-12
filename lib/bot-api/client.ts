import "server-only";

import { z } from "zod";

import { genericErrorMessage, isInternalDbError } from "@/lib/safe-error";

/**
 * Server-only HTTP client for a bot's admin API. The X-API-Key NEVER leaves the
 * server: this module is only importable from Server Components / Server Actions /
 * Route Handlers, and the key is read from the decrypted registry record here.
 */

export type BotConnection = {
  id: string;
  /** Base URL of the bot deployment, e.g. https://my-bot.fly.dev (no trailing slash). */
  baseUrl: string;
  /** Decrypted X-API-Key. Server-side only. */
  apiKey: string;
};

/**
 * A connection plus the encrypted registry columns it was built from, read in
 * the SAME query. Callers that later re-check "the bot is unchanged" compare
 * against `fingerprint`; a separate read could disagree after a re-key.
 */
export type BotConnectionSnapshot = {
  conn: BotConnection;
  fingerprint: {
    baseUrl: string;
    apiKeyCiphertext: string;
    apiKeyIv: string;
    apiKeyAuthTag: string;
  };
};

/** A non-2xx response from the bot (FastAPI `{ detail }` body parsed when present). */
export class BotApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(`Bot API ${status}: ${detail}`);
    this.name = "BotApiError";
  }
}

/**
 * The bot was unreachable (network error, timeout, DNS, etc.).
 *
 * `timedOut` separates "we gave up waiting" from "the connection never landed", because the
 * two have opposite retry semantics for writes. A refused connection means the request never
 * reached the bot and is safe to re-send; an abort after the body was transmitted leaves the
 * outcome genuinely unknown — the bot may have committed everything — so a blind retry can
 * duplicate work on deployments without content de-duplication.
 */
export class BotUnreachableError extends Error {
  constructor(
    message: string,
    readonly timedOut = false,
  ) {
    super(message);
    this.name = "BotUnreachableError";
  }
}

/** The response didn't match the contract schema. */
export class BotContractError extends Error {
  constructor(
    message: string,
    readonly issues: z.ZodIssue[],
  ) {
    super(message);
    this.name = "BotContractError";
  }
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
}

// A bot is a lower-trust principal: once its headers have arrived, the abort timer in
// botFetch is gone, so reading the body needs its own deadline and size cap. Without
// them a bot that stalls (undici's own bodyTimeout is 5 min) or streams without end
// holds the render open and makes this process buffer an unbounded body.
const BODY_TIMEOUT_MS = 30_000;
const BODY_MAX_BYTES = 16 * 1024 * 1024;

/** Read a response body as text with a deadline and a size cap. */
export async function readBoundedText(
  res: Response,
  path: string,
  { timeoutMs = BODY_TIMEOUT_MS, maxBytes = BODY_MAX_BYTES } = {},
): Promise<string> {
  const tooLarge = () => new BotContractError(`${path}: response too large`, []);
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!res.body) return "";

  const reader = res.body.getReader();
  let timedOut = false;
  // cancel() makes the pending read() resolve with done: true, so the flag is how
  // the loop below tells a deadline from a normal end of body.
  const timer = setTimeout(() => {
    timedOut = true;
    reader.cancel().catch(() => {});
  }, timeoutMs);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof BotContractError) throw err;
    throw new BotUnreachableError(
      timedOut ? `Reading ${path} timed out after ${timeoutMs}ms` : `Reading ${path} failed`,
      timedOut,
    );
  } finally {
    clearTimeout(timer);
  }
  if (timedOut) {
    throw new BotUnreachableError(`Reading ${path} timed out after ${timeoutMs}ms`, true);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function extractDetail(res: Response): Promise<string> {
  try {
    const body = JSON.parse(await readBoundedText(res, "error body", { maxBytes: 1024 * 1024 }));
    if (body && typeof body === "object" && "detail" in body) {
      const detail = (body as { detail: unknown }).detail;
      return typeof detail === "string" ? detail : JSON.stringify(detail);
    }
  } catch {
    // fall through to status text
  }
  return res.statusText || "request failed";
}

type FetchOptions = {
  timeoutMs?: number;
  /** Endpoints under /health* are auth-exempt; skip the X-API-Key. */
  authExempt?: boolean;
  query?: Record<string, string | number | undefined>;
  headers?: Record<string, string>;
};

/**
 * Raw fetch against a bot endpoint. Injects X-API-Key (unless authExempt),
 * enforces a timeout, and maps failures to typed errors. Returns the parsed
 * JSON (caller validates) unless `raw` Response handling is needed.
 */
export async function botFetch(
  conn: BotConnection,
  path: string,
  init: RequestInit = {},
  options: FetchOptions = {},
): Promise<Response> {
  const { timeoutMs = 10_000, authExempt = false, query, headers = {} } = options;

  const url = new URL(joinUrl(conn.baseUrl, path));
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
  }

  // Preserve headers set on `init` (e.g. a caller's `Content-Type: application/json`),
  // then layer `options.headers`, then the API key. Passing `headers: finalHeaders`
  // to fetch below replaces `init.headers` wholesale, so they must be merged in here
  // — otherwise a JSON body would go out as text/plain and the bot would reject it.
  const finalHeaders = new Headers(init.headers);
  try {
    for (const [k, v] of Object.entries(headers)) finalHeaders.set(k, v);
    if (!authExempt) finalHeaders.set("X-API-Key", conn.apiKey);
  } catch {
    // Headers.set throws a TypeError whose message can quote the (secret) key when
    // it holds an illegal character. Never forward it: members see this text.
    throw new BotUnreachableError(`Request to ${path} could not be built (invalid header value)`);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...init,
      headers: finalHeaders,
      signal: controller.signal,
      cache: "no-store",
      // Never follow a bot-supplied redirect off-bot (it would carry the API key).
      // All paths below are the canonical bot routes, so a 3xx means the registered
      // base URL is not the bot's final URL.
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      throw new BotApiError(res.status, "bot answered with a redirect; register its final URL");
    }
    return res;
  } catch (err) {
    if (err instanceof BotApiError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new BotUnreachableError(`Request to ${path} timed out after ${timeoutMs}ms`, true);
    }
    throw new BotUnreachableError(
      err instanceof Error ? err.message : `Request to ${path} failed`,
    );
  } finally {
    clearTimeout(timeout);
  }
}

/** Fetch + status check + schema validation in one go. */
export async function botFetchJson<T>(
  conn: BotConnection,
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
  options: FetchOptions = {},
): Promise<T> {
  const res = await botFetch(conn, path, init, options);
  if (!res.ok) {
    throw new BotApiError(res.status, await extractDetail(res));
  }
  const text = await readBoundedText(res, path);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BotContractError(`${path}: response was not valid JSON`, []);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new BotContractError(`${path}: response failed schema validation`, parsed.error.issues);
  }
  return parsed.data;
}

/** A serializable description of any bot-API failure, safe to surface to the UI. */
export type BotApiFailure = {
  kind: "http" | "unreachable" | "contract";
  status?: number;
  message: string;
  /** Only meaningful when kind is "unreachable" — see BotUnreachableError. */
  timedOut?: boolean;
};

export function toFailure(err: unknown): BotApiFailure {
  if (err instanceof BotApiError) {
    return { kind: "http", status: err.status, message: err.detail };
  }
  if (err instanceof BotUnreachableError) {
    return { kind: "unreachable", message: err.message, timedOut: err.timedOut };
  }
  if (err instanceof BotContractError) {
    return { kind: "contract", message: err.message };
  }
  if (isInternalDbError(err)) {
    return { kind: "unreachable", message: genericErrorMessage(err, "Unexpected error") };
  }
  return { kind: "unreachable", message: err instanceof Error ? err.message : "Unknown error" };
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: BotApiFailure };

/** Wrap a bot-API call so callers can render graceful error states instead of crashing. */
export async function tryBot<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    return { ok: false, error: toFailure(err) };
  }
}
