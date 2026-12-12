import "server-only";

import { cache } from "react";

import {
  BotApiError,
  type BotConnection,
  botFetch,
  botFetchJson,
  extractDetail,
  readBoundedText,
} from "./client";
import {
  BroadcastPlatformsResponseSchema,
  BroadcastPreviewResponseSchema,
  BroadcastRecipientsResponseSchema,
  BroadcastSchema,
  BroadcastsResponseSchema,
  BugReportDetailSchema,
  BugReportsResponseSchema,
  ContactSchema,
  EffectivePromptSchema,
  HealthRawSchema,
  KbBatchUploadResponseSchema,
  KbDeleteResponseSchema,
  KbListResponseSchema,
  KbUploadResponseSchema,
  MessagesResponseSchema,
  OverviewSchema,
  ProcessesSchema,
  PromptSchema,
  PromptSectionsSchema,
  ScheduledSendPreviewSchema,
  ScheduledSendRunDetailSchema,
  ScheduledSendRunSchema,
  ScheduledSendRunsResponseSchema,
  ScheduledSendSchema,
  ScheduledSendsResponseSchema,
  SettingsResponseSchema,
  UsersResponseSchema,
  WhatsAppLogoutResponseSchema,
  WhatsAppStatusSchema,
  type Broadcast,
  type BroadcastAudience,
  type BroadcastPlatform,
  type BroadcastPlatformsResponse,
  type BroadcastPreviewResponse,
  type BroadcastRecipientStatus,
  type BroadcastRecipientsResponse,
  type BroadcastsResponse,
  type BugReportDetail,
  type BugReportSource,
  type BugReportStatus,
  type BugReportsResponse,
  type Contact,
  type EffectivePrompt,
  type HealthRaw,
  type KbBatchUploadResponse,
  type KbDeleteResponse,
  type KbListResponse,
  type KbUploadResponse,
  type MessagesResponse,
  type Overview,
  type Processes,
  type Prompt,
  type PromptChat,
  type PromptSections,
  type PromptSurface,
  type ScheduledSend,
  type ScheduledSendAudience,
  type ScheduledSendChatType,
  type ScheduledSendContentType,
  type ScheduledSendPreview,
  type ScheduledSendRun,
  type ScheduledSendRunDetail,
  type ScheduledSendRunsResponse,
  type ScheduledSendSchedule,
  type ScheduledSendStatus,
  type ScheduledSendsResponse,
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

/**
 * One URL path segment built from an id or key. encodeURIComponent leaves "." and
 * ".." as they are, and WHATWG URL then collapses them, which would retarget the
 * request to a sibling path on the bot: refuse them (and the empty string).
 */
function pathSeg(value: string): string {
  if (value === "" || value === "." || value === "..") throw new Error("Invalid identifier");
  return encodeURIComponent(value);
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
    return HealthRawSchema.parse(JSON.parse(await readBoundedText(res, path)));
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

// ── Public contact ───────────────────────────────────────────────────────────
/**
 * The bot's public contact links (GET /contact, auth-exempt). A bot that predates the
 * route answers 404, which reads as null ("no contact info") rather than an error;
 * any other failure throws as usual. Cached per render like getHealth, so the layout
 * header and the overview page share one round-trip.
 */
export const getContact = cache(async (conn: BotConnection): Promise<Contact | null> => {
  try {
    return await botFetchJson(conn, "/contact", ContactSchema, {}, { authExempt: true, timeoutMs: 6_000 });
  } catch (err) {
    if (err instanceof BotApiError && err.status === 404) return null;
    throw err;
  }
});

/**
 * Run an optional route: a bot that predates it answers 404, which reads as `null`
 * ("unsupported") instead of an error. Every other failure throws as usual.
 */
export async function orNullOn404<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof BotApiError && err.status === 404) return null;
    throw err;
  }
}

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

export type EffectivePromptQuery = {
  chat?: PromptChat;
  surface?: PromptSurface;
  /** Render for a real user, by any of their chat ids (the bot resolves it like /admin/users/{jid}). */
  jid?: string;
};

/**
 * The instructions the model gets, built by the bot's own hooks (optional route: null on
 * an older bot). It runs every instruction hook, so it gets more room than a plain read.
 * A `jid` the bot doesn't know answers 404 too, so callers that pass one must tell the
 * two apart by first checking the route exists (see the Prompt page).
 */
export function getEffectivePrompt(
  conn: BotConnection,
  query: EffectivePromptQuery = {},
): Promise<EffectivePrompt> {
  return botFetchJson(conn, "/admin/prompt/effective", EffectivePromptSchema, {}, {
    query: { chat: query.chat, surface: query.surface, jid: query.jid },
    timeoutMs: 15_000,
  });
}

export function getPromptSections(conn: BotConnection): Promise<PromptSections> {
  return botFetchJson(conn, "/admin/prompt/sections", PromptSectionsSchema);
}

/**
 * Save one section's override. `base_hash` is the `default_hash` the editor showed; the bot
 * answers 409 when the code default changed since. Content equal to the default deletes the
 * override, and "" leaves the section out of the prompt.
 */
export function putPromptSection(
  conn: BotConnection,
  key: string,
  body: { content: string; base_hash: string },
): Promise<PromptSections> {
  return botFetchJson(conn, `/admin/prompt/sections/${pathSeg(key)}`, PromptSectionsSchema, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function deletePromptSection(conn: BotConnection, key: string): Promise<PromptSections> {
  return botFetchJson(conn, `/admin/prompt/sections/${pathSeg(key)}`, PromptSectionsSchema, {
    method: "DELETE",
  });
}

// ── Processes ────────────────────────────────────────────────────────────────
export function getProcesses(conn: BotConnection): Promise<Processes> {
  return botFetchJson(conn, "/admin/processes", ProcessesSchema);
}

// ── Settings ─────────────────────────────────────────────────────────────────
const MASK = "********";

/** Never trust a bot to mask its secrets: blank every secret value server-side. */
function maskSettings(res: SettingsResponse): SettingsResponse {
  return {
    settings: res.settings.map((s) =>
      s.secret
        ? {
            ...s,
            value: MASK,
            default: MASK,
            processes: s.processes?.map((p) => ({ ...p, value: MASK })),
          }
        : s,
    ),
  };
}

export async function getSettings(conn: BotConnection): Promise<SettingsResponse> {
  return maskSettings(await botFetchJson(conn, "/admin/settings", SettingsResponseSchema));
}

export async function patchSettings(
  conn: BotConnection,
  overrides: Record<string, SettingValue>,
): Promise<SettingsResponse> {
  return maskSettings(
    await botFetchJson(conn, "/admin/settings", SettingsResponseSchema, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ overrides }),
    }),
  );
}

export async function deleteSetting(conn: BotConnection, key: string): Promise<SettingsResponse> {
  return maskSettings(
    await botFetchJson(conn, `/admin/settings/${pathSeg(key)}`, SettingsResponseSchema, {
      method: "DELETE",
    }),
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
    `/admin/users/${pathSeg(jid)}/messages`,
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

/**
 * The bot validates uploads with a CASE-SENSITIVE `filename.endswith(".pdf")`, so
 * `Report.PDF` comes back "Only PDF files are supported" despite being a perfectly good
 * PDF. FleetView's own guards are case-insensitive, so such a file sails past us and is
 * rejected at the bot. Normalise just the extension in the multipart part name; the stem
 * the operator sees is untouched.
 */
function pdfPartName(name: string): string {
  return name.replace(/\.pdf$/i, ".pdf");
}

export function uploadKb(conn: BotConnection, file: File): Promise<KbUploadResponse> {
  const form = new FormData();
  form.append("file", file, pdfPartName(file.name));
  return botFetchJson(
    conn,
    "/knowledge-base/upload",
    KbUploadResponseSchema,
    { method: "POST", body: form },
    { timeoutMs: 60_000 },
  );
}

/**
 * Batch upload: every file goes out as a repeated `files` part in one multipart body.
 * Answers 200 with per-file outcomes even when everything was rejected, so the caller
 * must inspect `results` rather than relying on the status code.
 *
 * The timeout scales with the payload — the bot streams each file to disk in 8KB chunks
 * before it replies, so a full 45MB group needs materially longer than the flat 60s the
 * single-file call uses. 45s base + 1.5s/MB; a full group lands at ~112s and the largest
 * legal group (one 50MB file) at 120s, so the 180s ceiling is a guard against a future
 * budget change rather than a limit that binds today.
 *
 * A timeout here is INDETERMINATE, not a failure: the abort only unwinds our side, and if
 * the body already reached the bot it may have committed every file. Callers must not
 * blindly re-send — see BotUnreachableError.timedOut.
 */
export function uploadKbBatch(
  conn: BotConnection,
  files: File[],
): Promise<KbBatchUploadResponse> {
  const form = new FormData();
  for (const file of files) form.append("files", file, pdfPartName(file.name));
  const totalMb = files.reduce((sum, f) => sum + f.size, 0) / (1024 * 1024);
  const timeoutMs = Math.min(180_000, 45_000 + Math.round(totalMb * 1_500));
  return botFetchJson(
    conn,
    "/knowledge-base/upload/batch",
    KbBatchUploadResponseSchema,
    { method: "POST", body: form },
    { timeoutMs },
  );
}

export function deleteKb(conn: BotConnection, documentId: string): Promise<KbDeleteResponse> {
  return botFetchJson(
    conn,
    `/knowledge-base/documents/${pathSeg(documentId)}`,
    KbDeleteResponseSchema,
    { method: "DELETE" },
  );
}

// ── Broadcasts ───────────────────────────────────────────────────────────────
// A bot that predates broadcasts answers 404 on all of these; callers treat that
// as "unsupported" rather than an error.

/** Which chat clients the bot can reach right now (it probes each, up to ~3s). */
export function getBroadcastPlatforms(conn: BotConnection): Promise<BroadcastPlatformsResponse> {
  return botFetchJson(conn, "/admin/broadcasts/platforms", BroadcastPlatformsResponseSchema);
}

/** `platforms` omitted = every reachable chat client. */
export type BroadcastTarget = { audience: BroadcastAudience; platforms?: BroadcastPlatform[] };

export function previewBroadcast(
  conn: BotConnection,
  target: BroadcastTarget,
): Promise<BroadcastPreviewResponse> {
  // Same work as create minus the insert (client probe + audience plan), so same budget.
  return botFetchJson(
    conn,
    "/admin/broadcasts/preview",
    BroadcastPreviewResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(target),
    },
    { timeoutMs: 20_000 },
  );
}

/**
 * Snapshot the recipients and queue the broadcast. The bot probes its clients and
 * inserts one row per recipient before answering, so give it more room than a read.
 * Re-sending the same `idempotency_key` returns the existing broadcast (200), which is
 * what makes a retry after a timeout safe.
 */
export function createBroadcast(
  conn: BotConnection,
  body: BroadcastTarget & { text: string; idempotency_key: string },
): Promise<Broadcast> {
  return botFetchJson(
    conn,
    "/admin/broadcasts",
    BroadcastSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    { timeoutMs: 20_000 },
  );
}

export function listBroadcasts(
  conn: BotConnection,
  params: { limit?: number; offset?: number } = {},
): Promise<BroadcastsResponse> {
  return botFetchJson(conn, "/admin/broadcasts", BroadcastsResponseSchema, {}, {
    query: { limit: params.limit, offset: params.offset },
  });
}

export function getBroadcast(conn: BotConnection, id: string): Promise<Broadcast> {
  return botFetchJson(conn, `/admin/broadcasts/${pathSeg(id)}`, BroadcastSchema);
}

export function getBroadcastRecipients(
  conn: BotConnection,
  id: string,
  params: { status?: BroadcastRecipientStatus; limit?: number; offset?: number } = {},
): Promise<BroadcastRecipientsResponse> {
  return botFetchJson(
    conn,
    `/admin/broadcasts/${pathSeg(id)}/recipients`,
    BroadcastRecipientsResponseSchema,
    {},
    { query: { status: params.status, limit: params.limit, offset: params.offset } },
  );
}

export type BroadcastControl = "pause" | "resume" | "cancel";

/** Pause / resume / cancel. The bot answers 409 when the current status doesn't allow it. */
export function controlBroadcast(
  conn: BotConnection,
  id: string,
  action: BroadcastControl,
): Promise<Broadcast> {
  return botFetchJson(conn, `/admin/broadcasts/${pathSeg(id)}/${action}`, BroadcastSchema, {
    method: "POST",
  });
}

// ── Bug reports ──────────────────────────────────────────────────────────────
// A bot that predates bug reports answers 404 on all of these; callers treat that
// as "unsupported" rather than an error.

export function listBugReports(
  conn: BotConnection,
  params: { status?: BugReportStatus; source?: BugReportSource; limit?: number; offset?: number } = {},
): Promise<BugReportsResponse> {
  return botFetchJson(conn, "/admin/bug-reports", BugReportsResponseSchema, {}, {
    query: { status: params.status, source: params.source, limit: params.limit, offset: params.offset },
  });
}

export function getBugReport(conn: BotConnection, id: string): Promise<BugReportDetail> {
  return botFetchJson(conn, `/admin/bug-reports/${pathSeg(id)}`, BugReportDetailSchema);
}

/**
 * Triage a report. `resolution_note` omitted = unchanged, `null` = cleared. The bot
 * answers 409 when reopening while another open report already tracks the same error.
 */
export function updateBugReport(
  conn: BotConnection,
  id: string,
  body: { status: BugReportStatus; resolution_note?: string | null },
): Promise<BugReportDetail> {
  return botFetchJson(conn, `/admin/bug-reports/${pathSeg(id)}`, BugReportDetailSchema, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** 204 with no body, so there is nothing to validate. */
export async function deleteBugReport(conn: BotConnection, id: string): Promise<void> {
  const res = await botFetch(conn, `/admin/bug-reports/${pathSeg(id)}`, { method: "DELETE" });
  if (!res.ok) throw new BotApiError(res.status, await extractDetail(res));
}

// ── Scheduled sends ("Envios programados") ───────────────────────────────────
// A bot that predates them answers 404 on all of these; the tab renders "unsupported".

/** The editable fields, as the bot takes them on create, PATCH and preview. */
export type ScheduledSendFields = {
  name?: string;
  content_type?: ScheduledSendContentType;
  content?: string;
  audience?: ScheduledSendAudience;
  chat_jids?: string[] | null;
  regions?: string[] | null;
  platforms?: BroadcastPlatform[] | null;
  schedule?: ScheduledSendSchedule;
  status?: "active" | "paused";
  created_by?: string | null;
};

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const sendPath = (id: string) => `/admin/scheduled-sends/${pathSeg(id)}`;

export function listScheduledSends(
  conn: BotConnection,
  params: { status?: ScheduledSendStatus; limit?: number; offset?: number } = {},
): Promise<ScheduledSendsResponse> {
  // The answer carries the live region list, which the bot reads from its data API.
  return botFetchJson(conn, "/admin/scheduled-sends", ScheduledSendsResponseSchema, {}, {
    query: { status: params.status, limit: params.limit, offset: params.offset },
    timeoutMs: 15_000,
  });
}

export function getScheduledSend(conn: BotConnection, id: string): Promise<ScheduledSend> {
  return botFetchJson(conn, sendPath(id), ScheduledSendSchema);
}

/** Re-sending the same `idempotency_key` returns the existing send (200), so a retry after a timeout is safe. */
export function createScheduledSend(
  conn: BotConnection,
  body: ScheduledSendFields & { idempotency_key: string },
): Promise<ScheduledSend> {
  return botFetchJson(conn, "/admin/scheduled-sends", ScheduledSendSchema, jsonInit("POST", body), {
    timeoutMs: 20_000,
  });
}

export function updateScheduledSend(
  conn: BotConnection,
  id: string,
  body: ScheduledSendFields,
): Promise<ScheduledSend> {
  return botFetchJson(conn, sendPath(id), ScheduledSendSchema, jsonInit("PATCH", body), { timeoutMs: 20_000 });
}

export type ScheduledSendControl = "pause" | "resume" | "cancel";

/** The bot answers 409 when the current status doesn't allow it. */
export function controlScheduledSend(
  conn: BotConnection,
  id: string,
  action: ScheduledSendControl,
): Promise<ScheduledSend> {
  return botFetchJson(conn, `${sendPath(id)}/${action}`, ScheduledSendSchema, { method: "POST" });
}

/** "Send now": 202 with the new run; 409 while another run is in progress or for a cancelled send. */
export function runScheduledSend(conn: BotConnection, id: string): Promise<ScheduledSendRun> {
  return botFetchJson(conn, `${sendPath(id)}/run`, ScheduledSendRunSchema, { method: "POST" }, { timeoutMs: 20_000 });
}

export type ScheduledSendPreviewRequest = ScheduledSendFields & {
  scheduled_send_id?: string;
  generate?: boolean;
  sample_region?: string;
  sample_chat_type?: ScheduledSendChatType;
};

/**
 * Who a send would reach and what it costs; with `generate`, the bot also runs the agent once
 * for a sample text (up to two attempts under its own timeout), so that call gets minutes.
 */
export function previewScheduledSend(
  conn: BotConnection,
  body: ScheduledSendPreviewRequest,
): Promise<ScheduledSendPreview> {
  return botFetchJson(conn, "/admin/scheduled-sends/preview", ScheduledSendPreviewSchema, jsonInit("POST", body), {
    timeoutMs: body.generate ? 150_000 : 30_000,
  });
}

export function listScheduledSendRuns(
  conn: BotConnection,
  id: string,
  params: { limit?: number; offset?: number } = {},
): Promise<ScheduledSendRunsResponse> {
  return botFetchJson(conn, `${sendPath(id)}/runs`, ScheduledSendRunsResponseSchema, {}, {
    query: { limit: params.limit, offset: params.offset },
  });
}

/** Rate-limit exempt on the bot, so active runs can be polled. */
export function getScheduledSendRun(conn: BotConnection, runId: string): Promise<ScheduledSendRunDetail> {
  return botFetchJson(
    conn,
    `/admin/scheduled-sends/runs/${pathSeg(runId)}`,
    ScheduledSendRunDetailSchema,
  );
}
