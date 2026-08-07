import "server-only";

import { cache } from "react";

import { type BotConnection, botFetch, botFetchJson } from "./client";
import {
  HealthRawSchema,
  KbBatchUploadResponseSchema,
  KbDeleteResponseSchema,
  KbListResponseSchema,
  KbUploadResponseSchema,
  MessagesResponseSchema,
  OverviewSchema,
  PromptSchema,
  SettingsResponseSchema,
  UsersResponseSchema,
  WhatsAppLogoutResponseSchema,
  WhatsAppStatusSchema,
  type HealthRaw,
  type KbBatchUploadResponse,
  type KbDeleteResponse,
  type KbListResponse,
  type KbUploadResponse,
  type MessagesResponse,
  type Overview,
  type Prompt,
  type SettingValue,
  type SettingsResponse,
  type UsersResponse,
  type WhatsAppLogoutResponse,
  type WhatsAppStatus,
} from "./schemas";

export * from "./client";
export * from "./schemas";

/** Normalised dependency-check state derived from the bot's health check values. */
export type DepState = "ok" | "fail";
export type Health = {
  status: "healthy" | "degraded";
  checks: { postgres: DepState; redis: DepState };
};

/** A health check value is "ok"/true when passing; anything else (incl. "fail: …") is a failure. */
function depState(value: string | boolean | undefined): DepState {
  if (value === true) return "ok";
  if (typeof value === "string" && value.trim().toLowerCase() === "ok") return "ok";
  return "fail";
}

/** True once we've found a body that actually carries dependency checks. */
function hasChecks(raw: HealthRaw): boolean {
  const c = raw.checks;
  return !!c && (c.postgres !== undefined || c.database !== undefined || c.redis !== undefined);
}

/** Fetch one health endpoint (auth-exempt) and parse it leniently; 404 → no checks. */
async function readHealth(conn: BotConnection, path: string): Promise<HealthRaw> {
  const res = await botFetch(conn, path, {}, { authExempt: true, timeoutMs: 8_000 });
  if (res.status === 404) return {};
  try {
    return HealthRawSchema.parse(await res.json());
  } catch {
    // A 503 still carries the checks body; a body that isn't health-shaped just
    // yields "no checks" and lets the caller fall back / report degraded.
    return {};
  }
}

/**
 * Resolve Postgres + Redis status. Deployments differ on which endpoint carries
 * the checks (`/health` vs `/health/ready`) and how the db key is spelled
 * (`postgres` vs `database`), so we try `/health` first and fall back to
 * `/health/ready` when the first body has no checks. A genuinely unreachable bot
 * makes botFetch throw (→ surfaced as "Unreachable"); a reachable bot that simply
 * reports no checks renders as degraded rather than crashing.
 *
 * Wrapped in React `cache()` so callers sharing a `conn` reference within one
 * server render (the layout's two status badges and the overview health card all
 * pass the cached `getBotConnection` result) dedupe to a single /health round-trip.
 */
export const getHealth = cache(async (conn: BotConnection): Promise<Health> => {
  let raw = await readHealth(conn, "/health");
  if (!hasChecks(raw)) {
    const ready = await readHealth(conn, "/health/ready");
    if (hasChecks(ready)) raw = ready;
  }
  const checks = raw.checks ?? {};
  const postgres = depState(checks.postgres ?? checks.database);
  const redis = depState(checks.redis);
  const status = postgres === "ok" && redis === "ok" ? "healthy" : "degraded";
  return { status, checks: { postgres, redis } };
});

export function getOverview(conn: BotConnection): Promise<Overview> {
  return botFetchJson(conn, "/admin/overview", OverviewSchema);
}

// ── Prompt ───────────────────────────────────────────────────────────────────
export function getPrompt(conn: BotConnection): Promise<Prompt> {
  return botFetchJson(conn, "/admin/prompt", PromptSchema);
}

export function putPrompt(conn: BotConnection, content: string): Promise<Prompt> {
  return botFetchJson(conn, "/admin/prompt", PromptSchema, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
}

export function deletePrompt(conn: BotConnection): Promise<Prompt> {
  return botFetchJson(conn, "/admin/prompt", PromptSchema, { method: "DELETE" });
}

// ── Settings ─────────────────────────────────────────────────────────────────
export function getSettings(conn: BotConnection): Promise<SettingsResponse> {
  return botFetchJson(conn, "/admin/settings", SettingsResponseSchema);
}

export function patchSettings(
  conn: BotConnection,
  overrides: Record<string, SettingValue>,
): Promise<SettingsResponse> {
  return botFetchJson(conn, "/admin/settings", SettingsResponseSchema, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ overrides }),
  });
}

export function deleteSetting(conn: BotConnection, key: string): Promise<SettingsResponse> {
  return botFetchJson(
    conn,
    `/admin/settings/${encodeURIComponent(key)}`,
    SettingsResponseSchema,
    { method: "DELETE" },
  );
}

// ── Conversations ────────────────────────────────────────────────────────────
export function getUsers(
  conn: BotConnection,
  params: { limit?: number; offset?: number } = {},
): Promise<UsersResponse> {
  return botFetchJson(conn, "/admin/users", UsersResponseSchema, {}, {
    query: { limit: params.limit, offset: params.offset },
  });
}

export function getMessages(
  conn: BotConnection,
  jid: string,
  params: { limit?: number; offset?: number } = {},
): Promise<MessagesResponse> {
  return botFetchJson(
    conn,
    `/admin/users/${encodeURIComponent(jid)}/messages`,
    MessagesResponseSchema,
    {},
    { query: { limit: params.limit, offset: params.offset } },
  );
}

// ── WhatsApp QR / connection ─────────────────────────────────────────────────
export function getWhatsappQr(conn: BotConnection): Promise<WhatsAppStatus> {
  // Short timeout: this is polled interactively, and an unreachable Baileys
  // client should surface quickly. The backend itself returns "unavailable"
  // (200) when Baileys is down, so a thrown error here is a real transport fault.
  return botFetchJson(conn, "/admin/whatsapp/qr", WhatsAppStatusSchema, {}, { timeoutMs: 6_000 });
}

export function logoutWhatsapp(conn: BotConnection): Promise<WhatsAppLogoutResponse> {
  // Explicit mutating action (not a poll): the bot asks WhatsApp to unlink the
  // Baileys device, clears its stored creds, and re-initialises so a fresh QR is
  // issued. Give it more room than the QR poll — this does real work.
  return botFetchJson(
    conn,
    "/admin/whatsapp/logout",
    WhatsAppLogoutResponseSchema,
    { method: "POST" },
    { timeoutMs: 15_000 },
  );
}

// ── Knowledge base ───────────────────────────────────────────────────────────
export function getKbDocuments(
  conn: BotConnection,
  params: { limit?: number; offset?: number; status?: string } = {},
): Promise<KbListResponse> {
  return botFetchJson(conn, "/knowledge-base/documents", KbListResponseSchema, {}, {
    query: { limit: params.limit, offset: params.offset, status: params.status },
  });
}

export function uploadKb(conn: BotConnection, file: File): Promise<KbUploadResponse> {
  const form = new FormData();
  form.append("file", file, file.name);
  return botFetchJson(
    conn,
    "/knowledge-base/upload",
    KbUploadResponseSchema,
    { method: "POST", body: form },
    { timeoutMs: 60_000 },
  );
}

/**
 * Multi-file upload. The bot validates each file independently and returns a
 * per-file result, so a rejected PDF doesn't fail the rest of the batch. The long
 * timeout is deliberate: the endpoint parses every PDF inline before responding.
 */
export function uploadKbBatch(conn: BotConnection, files: File[]): Promise<KbBatchUploadResponse> {
  const form = new FormData();
  for (const file of files) form.append("files", file, file.name);
  return botFetchJson(
    conn,
    "/knowledge-base/upload/batch",
    KbBatchUploadResponseSchema,
    { method: "POST", body: form },
    { timeoutMs: 180_000 },
  );
}

export function deleteKb(conn: BotConnection, documentId: string): Promise<KbDeleteResponse> {
  return botFetchJson(
    conn,
    `/knowledge-base/documents/${encodeURIComponent(documentId)}`,
    KbDeleteResponseSchema,
    { method: "DELETE" },
  );
}
