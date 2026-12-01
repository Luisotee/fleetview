import { z } from "zod";

import { parseBotDate } from "@/lib/utils";

/**
 * Zod schemas mirroring the bot's HTTP contract EXACTLY (see the backend's
 * routes/admin.py + schemas.py). Every bot-API response is validated against
 * these at the boundary — we never trust the shape coming off the wire.
 *
 * Field names/types/enums intentionally match the Python serializers 1:1.
 */

// ── Health ───────────────────────────────────────────────────────────────────
// Deployments vary: some expose the dependency checks on GET /health, others on
// GET /health/ready (both auth-exempt). The db key is "postgres" on some builds
// and "database" on others, and a check value may be a string ("ok" / "fail: …")
// or a boolean. We accept all of these and normalise to ok/fail downstream, so
// the schema is intentionally lenient (health is a best-effort signal, unlike the
// strictly-validated data endpoints below). Unknown extra keys are ignored.
const HealthCheckValueSchema = z.union([z.string(), z.boolean()]);

export const HealthRawSchema = z.object({
  status: z.string().optional(),
  checks: z
    .object({
      postgres: HealthCheckValueSchema.optional(),
      database: HealthCheckValueSchema.optional(),
      redis: HealthCheckValueSchema.optional(),
    })
    .optional(),
});
export type HealthRaw = z.infer<typeof HealthRawSchema>;

// ── Overview ─────────────────────────────────────────────────────────────────
// LlamaParse credits (curupira-bot `llama_credits.py`). The pool is one org shared by every
// bot using the same key, so several bots can show the same number. Lenient on purpose:
// a drifted shape must not take the whole overview (users, messages, KB) down with it.
export const LlamaCreditsSchema = z.object({
  remaining: z.number(), // 0 is a real "none left"
  reserve: z.number(),
  // ISO string, naive UTC (parseBotDate). An unparseable one is dropped to null: formatting an
  // Invalid Date would throw and crash the page.
  resets_at: z
    .string()
    .refine((s) => !Number.isNaN(parseBotDate(s).getTime()))
    .nullable()
    .optional()
    .catch(null),
  tier: z.string().nullable().optional(),
});
export type LlamaCredits = z.infer<typeof LlamaCreditsSchema>;

// GET /admin/overview -> lifetime totals
export const OverviewSchema = z.object({
  users: z.number(),
  messages: z.number(),
  knowledge_base_documents: z.number(),
  // Added with bug reports; bots that predate them omit it (missing, not zero).
  open_bug_reports: z.number().optional(),
  // Absent on older bots; null when the bot has no LLAMA_CLOUD_API_KEY or the balance is
  // unreadable. Both render nothing. `.catch(null)` keeps a malformed value from failing the parse.
  llama_credits: LlamaCreditsSchema.nullable().optional().catch(null),
});
export type Overview = z.infer<typeof OverviewSchema>;

// ── Prompt ───────────────────────────────────────────────────────────────────
// GET/PUT/DELETE /admin/prompt
export const PromptSchema = z.object({
  content: z.string(),
  is_overridden: z.boolean(),
  default_length: z.number(),
  updated_at: z.string().nullable(),
  // Added with prompt sections (curupira first); older bots omit both.
  // stale: a whole-prompt override exists but is ignored, because the code default changed.
  stale: z.boolean().optional(),
  sections_overridden: z.number().optional(),
});
export type Prompt = z.infer<typeof PromptSchema>;

// GET /admin/prompt/effective?chat&surface&jid|user_id — the exact instructions the model
// gets, built by the bot's own hooks. Optional route: older bots answer 404. The enums are
// closed by contract; they live only on this endpoint, so a drift shows this view's error
// card and never blanks the legacy editor.
export const PromptChatSchema = z.enum(["private", "group"]);
export type PromptChat = z.infer<typeof PromptChatSchema>;
export const PromptSurfaceSchema = z.enum(["whatsapp", "telegram", "web"]);
export type PromptSurface = z.infer<typeof PromptSurfaceSchema>;

export const PromptBlockSchema = z.object({
  // "section:<key>", "hook:<function name>" or "whole_override".
  key: z.string(),
  kind: z.enum(["section", "hook"]),
  title: z.string(),
  content: z.string(),
  source: z.enum(["code", "override"]),
  editable: z.boolean(),
  stale_override: z.boolean(),
});
export type PromptBlock = z.infer<typeof PromptBlockSchema>;

export const EffectivePromptSchema = z.object({
  content: z.string(),
  length: z.number(),
  chat: PromptChatSchema,
  surface: PromptSurfaceSchema,
  user_id: z.string().nullable(),
  prompt_code_hash: z.string(),
  generated_at: z.string(),
  blocks: z.array(PromptBlockSchema),
});
export type EffectivePrompt = z.infer<typeof EffectivePromptSchema>;

// GET /admin/prompt/sections; PUT/DELETE /admin/prompt/sections/{key} answer the same shape.
export const PromptSectionStatusSchema = z.enum(["default", "override", "stale"]);
export type PromptSectionStatus = z.infer<typeof PromptSectionStatusSchema>;

export const PromptSectionSchema = z.object({
  key: z.string(),
  title: z.string(),
  default: z.string(),
  default_hash: z.string(),
  override: z.string().nullable(),
  override_base_hash: z.string().nullable(),
  override_updated_at: z.string().nullable(),
  // stale = the override is paused because the code default changed since it was saved.
  status: PromptSectionStatusSchema,
  effective: z.string(),
  // false while a fresh whole-prompt override shadows every section. Added later in the
  // same contract; absent = true.
  applied: z.boolean().optional(),
  // A stored override for a key the code no longer has: status "stale", never applied,
  // empty default/default_hash; DELETE accepts its key. Absent = false.
  orphan: z.boolean().optional(),
});
export type PromptSection = z.infer<typeof PromptSectionSchema>;

export const PromptSectionsSchema = z.object({
  sections: z.array(PromptSectionSchema),
  whole_override: z.object({
    active: z.boolean(),
    stale: z.boolean(),
    updated_at: z.string().nullable(),
  }),
});
export type PromptSections = z.infer<typeof PromptSectionsSchema>;

/** Mirrors the bot's PromptSectionUpdate.content max_length. */
export const PROMPT_SECTION_MAX = 100_000;

// ── Processes ────────────────────────────────────────────────────────────────
// GET /admin/processes — live Python processes from their Redis heartbeats. Optional
// route (404 on older bots). `process` is an open string ("api" | "worker" today).
export const ProcessInfoSchema = z.object({
  process: z.string(),
  instance: z.string(),
  pid: z.number(),
  started_at: z.string(),
  last_seen_at: z.string(),
  prompt_code_hash: z.string(),
});
export type ProcessInfo = z.infer<typeof ProcessInfoSchema>;

export const ProcessesSchema = z.object({
  processes: z.array(ProcessInfoSchema),
  prompt_code_mismatch: z.boolean(),
});
export type Processes = z.infer<typeof ProcessesSchema>;

// ── Settings ─────────────────────────────────────────────────────────────────
// GET /admin/settings -> { settings: [...] }
export const SettingTypeSchema = z.enum(["str", "int", "float", "bool"]);
export type SettingType = z.infer<typeof SettingTypeSchema>;

// value/default can be string | number | boolean | null (masked secrets are "********")
const SettingValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type SettingValue = z.infer<typeof SettingValueSchema>;

export const SettingSchema = z.object({
  key: z.string(),
  value: SettingValueSchema,
  default: SettingValueSchema,
  source: z.enum(["default", "override"]),
  hot: z.boolean(),
  category: z.string(),
  type: SettingTypeSchema,
  description: z.string(),
  choices: z.array(z.string()).nullable().optional(),
  secret: z.boolean(),
  // Added with process heartbeats; older bots omit both. `processes` is [] when no
  // heartbeat is live. restart_pending: a restart-only setting whose live processes disagree.
  processes: z
    .array(
      z.object({
        process: z.string(),
        instance: z.string(),
        // `Any` on the bot: anything outside the usual scalars is shown as JSON rather
        // than failing the whole Settings page over a display-only field.
        value: SettingValueSchema.or(z.unknown().transform((v): SettingValue => JSON.stringify(v) ?? null)),
        started_at: z.string(),
      }),
    )
    .optional(),
  restart_pending: z.boolean().optional(),
});
export type Setting = z.infer<typeof SettingSchema>;
export type SettingProcessValue = NonNullable<Setting["processes"]>[number];

export const SettingsResponseSchema = z.object({
  settings: z.array(SettingSchema),
});
export type SettingsResponse = z.infer<typeof SettingsResponseSchema>;

// ── Users / conversations ────────────────────────────────────────────────────
// GET /admin/users?limit&offset
export const UserSummarySchema = z.object({
  whatsapp_jid: z.string(),
  name: z.string().nullable(),
  // Added by newer bots; older deployments omit these keys entirely, so they are
  // optional AND nullable — we talk to independently-deployed bots that upgrade
  // on their own schedule.
  phone: z.string().nullable().optional(),
  whatsapp_lid: z.string().nullable().optional(),
  conversation_type: z.enum(["private", "group"]),
  message_count: z.number(),
  last_message_at: z.string().nullable(),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

export const UsersResponseSchema = z.object({
  users: z.array(UserSummarySchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});
export type UsersResponse = z.infer<typeof UsersResponseSchema>;

// GET /admin/users/{jid}/messages?limit&offset
export const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  sender_name: z.string().nullable(),
  timestamp: z.string(),
});
export type Message = z.infer<typeof MessageSchema>;

export const MessagesResponseSchema = z.object({
  whatsapp_jid: z.string().optional(),
  messages: z.array(MessageSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});
export type MessagesResponse = z.infer<typeof MessagesResponseSchema>;

// ── WhatsApp QR / connection ─────────────────────────────────────────────────
// GET /admin/whatsapp/qr
export const WhatsAppStatusSchema = z.object({
  status: z.enum(["connecting", "qr", "connected", "disconnected", "unavailable"]),
  connected: z.boolean(),
  qr: z.string().nullable(),
  qr_generated_at: z.string().nullable(),
});
export type WhatsAppStatus = z.infer<typeof WhatsAppStatusSchema>;

// POST /admin/whatsapp/logout — force the Baileys device to unlink + re-pair.
export const WhatsAppLogoutResponseSchema = z.object({
  success: z.boolean(),
  detail: z.string(),
});
export type WhatsAppLogoutResponse = z.infer<typeof WhatsAppLogoutResponseSchema>;

// ── Knowledge base ───────────────────────────────────────────────────────────
/**
 * Document lifecycle. The template and castanha stamp an accepted upload "pending";
 * curupira's fork stamps it "queued" before its Redis-stream worker picks it up (its
 * list endpoint's valid_statuses is
 * ["queued","pending","processing","completed","partial","failed"]).
 *
 * Both mean the same thing — accepted, not started — and the UI renders them identically.
 * Accepting both mirrors the union of the deployed contracts rather than loosening the
 * schema: without "queued", a single curupira upload makes GET /knowledge-base/documents
 * fail validation, and the resulting BotContractError blanks the whole Knowledge page.
 */
export const KbStatusSchema = z.enum([
  "queued",
  "pending",
  "processing",
  "completed",
  "partial",
  "failed",
]);
export type KbStatus = z.infer<typeof KbStatusSchema>;

export const KbDocumentSchema = z.object({
  id: z.string(),
  original_filename: z.string(),
  status: KbStatusSchema,
  chunk_count: z.number(),
  file_size_bytes: z.number(),
  upload_date: z.string(),
  processed_date: z.string().nullable(),
  error_message: z.string().nullable(),
  doc_metadata: z.unknown().nullable().optional(),
});
export type KbDocument = z.infer<typeof KbDocumentSchema>;

// GET /knowledge-base/documents -> { documents, total, limit, offset }
export const KbListResponseSchema = z.object({
  documents: z.array(KbDocumentSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});
export type KbListResponse = z.infer<typeof KbListResponseSchema>;

export const KbUploadResponseSchema = z.object({
  document_id: z.string(),
  filename: z.string(),
  status: z.string(),
  message: z.string(),
});
export type KbUploadResponse = z.infer<typeof KbUploadResponseSchema>;

/**
 * POST /knowledge-base/upload/batch — repeated `files` parts in ONE multipart body
 * (FastAPI `files: list[UploadFile] = File(...)`).
 *
 * This endpoint answers HTTP 200 even when every single file was rejected: the per-file
 * outcome lives in `results`, so callers must read `rejected`/`results` and must never
 * infer success from the status code.
 *
 * `document_id`/`message`/`error` are `str | None` on the bot and FastAPI emits them as
 * explicit nulls, so they are nullable; they are ALSO optional because bots are deployed
 * independently and a fork could set response_model_exclude_none.
 */
export const KbBatchFileResultSchema = z.object({
  filename: z.string(),
  status: z.enum(["accepted", "rejected"]),
  document_id: z.string().nullable().optional(),
  message: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
});
export type KbBatchFileResult = z.infer<typeof KbBatchFileResultSchema>;

export const KbBatchUploadResponseSchema = z.object({
  total_files: z.number(),
  accepted: z.number(),
  rejected: z.number(),
  results: z.array(KbBatchFileResultSchema),
  message: z.string(),
});
export type KbBatchUploadResponse = z.infer<typeof KbBatchUploadResponseSchema>;

export const KbDeleteResponseSchema = z.object({
  success: z.boolean(),
  message: z.string(),
  deleted_chunks: z.number().optional(),
});
export type KbDeleteResponse = z.infer<typeof KbDeleteResponseSchema>;

// ── Broadcasts ───────────────────────────────────────────────────────────────
// /admin/broadcasts/* (ai-boilerplate routes/broadcasts.py). The four enums are
// closed on purpose: the bot documents them as a FleetView contract. pause_reason
// and error_code stay open strings (the UI labels known codes and shows the raw
// value otherwise), so a new reason on the bot can't blank the page.
// Timestamps are naive UTC ("2026-09-28T12:00:00", no offset) — see parseBotDate.
export const BroadcastAudienceSchema = z.enum(["private", "groups", "all"]);
export type BroadcastAudience = z.infer<typeof BroadcastAudienceSchema>;

export const BroadcastPlatformSchema = z.enum(["baileys", "cloud", "telegram"]);
export type BroadcastPlatform = z.infer<typeof BroadcastPlatformSchema>;

export const BroadcastStatusSchema = z.enum(["queued", "running", "paused", "completed", "cancelled"]);
export type BroadcastStatus = z.infer<typeof BroadcastStatusSchema>;

export const BroadcastRecipientStatusSchema = z.enum(["pending", "sent", "failed", "skipped"]);
export type BroadcastRecipientStatus = z.infer<typeof BroadcastRecipientStatusSchema>;

export const BroadcastCountsSchema = z.object({
  total: z.number(),
  pending: z.number(),
  sent: z.number(),
  failed: z.number(),
  skipped: z.number(),
});
export type BroadcastCounts = z.infer<typeof BroadcastCountsSchema>;

export const BroadcastPlatformCountsSchema = BroadcastCountsSchema.extend({
  platform: BroadcastPlatformSchema,
  // When the lane's next message is due (naive UTC) and why it waits. Set only while the
  // broadcast is running and that lane is waiting; null while it sends. Older bots omit
  // both. waiting_for is closed on the bot (send_window | daily_cap | timelock |
  // batch_pause | delay | disconnected) but an open string here, like pause_reason: it sits
  // inside every listed broadcast, so a new reason must not fail the whole page.
  next_send_at: z.string().nullable().optional(),
  waiting_for: z.string().nullable().optional(),
});
export type BroadcastPlatformCounts = z.infer<typeof BroadcastPlatformCountsSchema>;

export const BroadcastSchema = z.object({
  id: z.string(),
  text: z.string(),
  footer: z.string(),
  audience: BroadcastAudienceSchema,
  platforms: z.array(BroadcastPlatformSchema),
  status: BroadcastStatusSchema,
  pause_reason: z.string().nullable(),
  created_at: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  counts: BroadcastCountsSchema,
  per_platform: z.array(BroadcastPlatformCountsSchema),
  // Set when a scheduled-send run delivers through this broadcast (null = a manual one).
  // Older bots omit both.
  scheduled_send_id: z.string().nullable().optional(),
  scheduled_send_run_id: z.string().nullable().optional(),
});
export type Broadcast = z.infer<typeof BroadcastSchema>;

// GET /admin/broadcasts?limit&offset
export const BroadcastsResponseSchema = z.object({
  broadcasts: z.array(BroadcastSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});
export type BroadcastsResponse = z.infer<typeof BroadcastsResponseSchema>;

// GET /admin/broadcasts/platforms
export const BroadcastPlatformsResponseSchema = z.object({
  platforms: z.array(z.object({ platform: BroadcastPlatformSchema, reachable: z.boolean() })),
});
export type BroadcastPlatformsResponse = z.infer<typeof BroadcastPlatformsResponseSchema>;

// POST /admin/broadcasts/preview
export const BroadcastPreviewResponseSchema = z.object({
  audience: BroadcastAudienceSchema,
  platforms: z.array(BroadcastPlatformSchema),
  total_recipients: z.number(),
  per_platform: z.array(
    z.object({
      platform: BroadcastPlatformSchema,
      recipients: z.number(),
      skipped_cloud_window: z.number(),
    }),
  ),
  opted_out: z.number(),
  not_whitelisted: z.number(),
  no_selected_platform: z.number(),
  skipped_cloud_window: z.number(),
  skipped_unknown_client: z.number(),
  estimated_baileys_seconds: z.number(),
});
export type BroadcastPreviewResponse = z.infer<typeof BroadcastPreviewResponseSchema>;

// ── Scheduled sends ("Envios programados") ───────────────────────────────────
// /admin/scheduled-sends/* (castanha-bot routes/scheduled_sends.py, ported to the other
// bots later). A bot that predates it answers 404 → "unsupported". The enums are closed by
// contract; run `error`, preview `warnings` and the recipients' error codes stay open.
// Timestamps are naive UTC; a schedule's `run_at` is naive in the send's `timezone`.
export const ScheduledSendContentTypeSchema = z.enum(["text", "prompt"]);
export type ScheduledSendContentType = z.infer<typeof ScheduledSendContentTypeSchema>;

export const ScheduledSendAudienceSchema = z.enum(["private", "groups", "all", "chats"]);
export type ScheduledSendAudience = z.infer<typeof ScheduledSendAudienceSchema>;

export const ScheduledSendStatusSchema = z.enum(["active", "paused", "finished", "cancelled"]);
export type ScheduledSendStatus = z.infer<typeof ScheduledSendStatusSchema>;

export const ScheduledSendScheduleKindSchema = z.enum(["once", "daily", "weekly", "monthly"]);
export type ScheduledSendScheduleKind = z.infer<typeof ScheduledSendScheduleKindSchema>;

export const ScheduledSendRunStatusSchema = z.enum([
  "preparing",
  "delivering",
  "completed",
  "failed",
  "missed",
  "cancelled",
]);
export type ScheduledSendRunStatus = z.infer<typeof ScheduledSendRunStatusSchema>;

export const ScheduledSendRunTriggerSchema = z.enum(["schedule", "manual"]);
export type ScheduledSendRunTrigger = z.infer<typeof ScheduledSendRunTriggerSchema>;

export const ScheduledSendChatTypeSchema = z.enum(["group", "private"]);
export type ScheduledSendChatType = z.infer<typeof ScheduledSendChatTypeSchema>;

/**
 * One flat object on the wire; the fields that apply depend on `kind` (once: run_at;
 * daily: time; weekly: time + weekdays, 0 = Sunday; monthly: time + day_of_month 1..28).
 * The bot stores it without nulls, so every field is optional.
 */
export const ScheduledSendScheduleSchema = z.object({
  kind: ScheduledSendScheduleKindSchema,
  run_at: z.string().nullable().optional(),
  time: z.string().nullable().optional(),
  weekdays: z.array(z.number()).nullable().optional(),
  day_of_month: z.number().nullable().optional(),
});
export type ScheduledSendSchedule = z.infer<typeof ScheduledSendScheduleSchema>;

export const ScheduledSendRunSchema = z.object({
  id: z.string(),
  scheduled_send_id: z.string(),
  scheduled_for: z.string(),
  trigger: ScheduledSendRunTriggerSchema,
  status: ScheduledSendRunStatusSchema,
  error: z.string().nullable(),
  broadcast_id: z.string().nullable(),
  counts: BroadcastCountsSchema,
  created_at: z.string(),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
});
export type ScheduledSendRun = z.infer<typeof ScheduledSendRunSchema>;

export const ScheduledSendRunTextSchema = z.object({
  region: z.string().nullable(),
  chat_type: ScheduledSendChatTypeSchema,
  text: z.string().nullable(),
  error: z.string().nullable(),
});
export type ScheduledSendRunText = z.infer<typeof ScheduledSendRunTextSchema>;

export const ScheduledSendRunDetailSchema = ScheduledSendRunSchema.extend({
  texts: z.array(ScheduledSendRunTextSchema),
});
export type ScheduledSendRunDetail = z.infer<typeof ScheduledSendRunDetailSchema>;

export const ScheduledSendSchema = z.object({
  id: z.string(),
  number: z.number(),
  name: z.string(),
  content_type: ScheduledSendContentTypeSchema,
  content: z.string(),
  audience: ScheduledSendAudienceSchema,
  chat_jids: z.array(z.string()).nullable(),
  regions: z.array(z.string()).nullable(),
  platforms: z.array(BroadcastPlatformSchema).nullable(),
  schedule: ScheduledSendScheduleSchema,
  timezone: z.string(),
  schedule_description: z.string(),
  status: ScheduledSendStatusSchema,
  next_run_at: z.string().nullable(),
  last_run: ScheduledSendRunSchema.nullable(),
  created_by: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type ScheduledSend = z.infer<typeof ScheduledSendSchema>;

/** Read-only here: the recap is managed by /admin/recap/* and the weekly_recap_* settings. */
export const WeeklyRecapSummarySchema = z.object({
  enabled: z.boolean(),
  weekday: z.number(),
  hour: z.number(),
  minute: z.number(),
  timezone: z.string(),
  default_prompt: z.string(),
  groups: z.number(),
  subscribers: z.number(),
});
export type WeeklyRecapSummary = z.infer<typeof WeeklyRecapSummarySchema>;

export const ScheduledSendsResponseSchema = z.object({
  scheduled_sends: z.array(ScheduledSendSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
  weekly_recap: WeeklyRecapSummarySchema,
  // The canonical region names a send accepts ([] when the bot can't read them) and the
  // zone a new send is created in. Optional so an early build without them still parses.
  regions: z.array(z.string()).optional(),
  timezone: z.string().optional(),
  // False on bots with no regions (they 422 a non-empty `regions` and ignore `sample_region`).
  // Missing (older builds) = regions are offered, as before.
  region_filter: z.boolean().optional(),
});
export type ScheduledSendsResponse = z.infer<typeof ScheduledSendsResponseSchema>;

export const ScheduledSendRunsResponseSchema = z.object({
  runs: z.array(ScheduledSendRunSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});
export type ScheduledSendRunsResponse = z.infer<typeof ScheduledSendRunsResponseSchema>;

export const ScheduledSendPreviewSchema = BroadcastPreviewResponseSchema.extend({
  audience: ScheduledSendAudienceSchema,
  skipped_unknown_client: z.number().optional(),
  skipped_duplicate: z.number().optional(),
  unknown_chats: z.number().optional(),
  opted_out_campaign: z.number().optional(),
  private_region_unresolved: z.number().optional(),
  estimated_agent_runs: z.number().optional(),
  agent_runs_upper_bound: z.boolean().optional(),
  next_runs: z.array(z.string()).optional(),
  warnings: z.array(z.string()).optional(),
  sample: z
    .object({
      region: z.string().nullable(),
      chat_type: ScheduledSendChatTypeSchema,
      text: z.string().nullable(),
      error: z.string().nullable(),
      prompt: z.string(),
    })
    .nullable()
    .optional(),
});
export type ScheduledSendPreview = z.infer<typeof ScheduledSendPreviewSchema>;

/** Mirrors the bot's limits (ScheduledSendFields + routes/scheduled_sends.py). */
export const SCHEDULED_SEND_LIMITS = {
  name: 120,
  text: 3500,
  prompt: 2000,
  chatJids: 500,
  regions: 50,
  createdBy: 120,
} as const;

// GET /admin/broadcasts/{id}/recipients?status&limit&offset
export const BroadcastRecipientSchema = z.object({
  address: z.string(),
  name: z.string().nullable(),
  platform: BroadcastPlatformSchema,
  status: BroadcastRecipientStatusSchema,
  error_code: z.string().nullable(),
  attempts: z.number(),
  sent_at: z.string().nullable(),
});
export type BroadcastRecipient = z.infer<typeof BroadcastRecipientSchema>;

export const BroadcastRecipientsResponseSchema = z.object({
  recipients: z.array(BroadcastRecipientSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});
export type BroadcastRecipientsResponse = z.infer<typeof BroadcastRecipientsResponseSchema>;

// ── Bug reports ──────────────────────────────────────────────────────────────
// /admin/bug-reports/* (ai-boilerplate routes/bug_reports.py). source and status
// are closed by contract; category, client_id, conversation_type and error_type
// stay open strings. Timestamps are naive UTC — see parseBotDate.
export const BugReportSourceSchema = z.enum(["user", "agent", "model_error", "job_crash", "pdf_failure"]);
export type BugReportSource = z.infer<typeof BugReportSourceSchema>;

export const BugReportStatusSchema = z.enum(["open", "resolved", "ignored"]);
export type BugReportStatus = z.infer<typeof BugReportStatusSchema>;

export const BugReportSummarySchema = z.object({
  id: z.string(),
  source: BugReportSourceSchema,
  status: BugReportStatusSchema,
  category: z.string().nullable(),
  title: z.string(),
  whatsapp_jid: z.string().nullable(),
  user_name: z.string().nullable(),
  client_id: z.string().nullable(),
  conversation_type: z.string().nullable(),
  error_type: z.string().nullable(),
  occurrences: z.number(),
  created_at: z.string(),
  last_seen_at: z.string(),
  resolved_at: z.string().nullable(),
});
export type BugReportSummary = z.infer<typeof BugReportSummarySchema>;

export const BugReportContextMessageSchema = z.object({
  role: z.string(),
  sender: z.string().nullable(),
  content: z.string(),
  at: z.string().nullable(),
});
export type BugReportContextMessage = z.infer<typeof BugReportContextMessageSchema>;

// GET/PATCH /admin/bug-reports/{id}. context is null after the user ran /clean.
export const BugReportDetailSchema = BugReportSummarySchema.extend({
  description: z.string(),
  job_id: z.string().nullable(),
  document_id: z.string().nullable(),
  models: z.string().nullable(),
  error_detail: z.string().nullable(),
  context: z.array(BugReportContextMessageSchema).nullable(),
  resolution_note: z.string().nullable(),
});
export type BugReportDetail = z.infer<typeof BugReportDetailSchema>;

// GET /admin/bug-reports?status&source&limit&offset. counts_by_status follows the
// source filter but not the status filter.
export const BugReportsResponseSchema = z.object({
  reports: z.array(BugReportSummarySchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
  counts_by_status: z.object({ open: z.number(), resolved: z.number(), ignored: z.number() }),
});
export type BugReportsResponse = z.infer<typeof BugReportsResponseSchema>;

/** Mirrors the bot's BugReportUpdateRequest.resolution_note max_length. */
export const BUG_REPORT_NOTE_MAX = 4000;

// ── Public contact ───────────────────────────────────────────────────────────
// GET /contact (auth-exempt, public): how a person reaches the bot. A channel that
// isn't configured, or whose client can't tell its handle right now, is null. Lenient
// on purpose, like health: bots will add fields over time, so unknown keys are
// stripped rather than rejected, and a missing channel key reads as null. Only http(s)
// URLs pass, because they end up as hrefs. The handle is normalized as defence (the
// contract says digits-only number, username without "@"): the UI adds its own "+" /
// "@", and a handle that is empty after normalizing drops that channel to null rather
// than failing the whole parse.
const ContactUrlSchema = z.url({ protocol: /^https?$/ });

export const ContactSchema = z.object({
  whatsapp: z
    .object({ number: z.string(), url: ContactUrlSchema })
    .nullable()
    .optional()
    .transform((v) => {
      const number = v?.number.replace(/\D/g, "");
      return v && number ? { ...v, number } : null;
    }),
  telegram: z
    .object({ username: z.string(), url: ContactUrlSchema })
    .nullable()
    .optional()
    .transform((v) => {
      const username = v?.username.trim().replace(/^@+/, "");
      return v && username ? { ...v, username } : null;
    }),
});
export type Contact = z.infer<typeof ContactSchema>;
