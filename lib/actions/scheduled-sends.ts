"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getBotConnectionOr404 } from "./_shared";
import {
  SCHEDULED_SEND_LIMITS,
  ScheduledSendChatTypeSchema,
  ScheduledSendStatusSchema,
  controlScheduledSend,
  createScheduledSend,
  getScheduledSend,
  getScheduledSendRun,
  listScheduledSendRuns,
  listScheduledSends,
  previewScheduledSend,
  runScheduledSend,
  toFailure,
  updateScheduledSend,
  type ScheduledSend,
  type ScheduledSendControl,
  type ScheduledSendPreview,
  type ScheduledSendRun,
  type ScheduledSendRunDetail,
  type ScheduledSendRunsResponse,
  type ScheduledSendsResponse,
} from "@/lib/bot-api";
import { getCurrentUser } from "@/lib/current-user";
import { writeAudit } from "@/lib/registry";
import { ScheduledSendFieldKeySchema, ScheduledSendInputSchema, pickFields } from "@/lib/scheduled-sends-shared";

export type SendResult = { ok: true; send: ScheduledSend } | { ok: false; error: string };
/** `unknown` = we stopped waiting after the request went out; retry with the SAME key. */
export type CreateSendResult = { ok: true; send: ScheduledSend } | { ok: false; error: string; unknown?: boolean };
export type SendsResult = { ok: true; data: ScheduledSendsResponse } | { ok: false; error: string };
export type RunResult = { ok: true; run: ScheduledSendRun } | { ok: false; error: string };
export type RunsResult = { ok: true; data: ScheduledSendRunsResponse } | { ok: false; error: string };
export type RunDetailResult = { ok: true; run: ScheduledSendRunDetail } | { ok: false; error: string };
export type SendPreviewResult = { ok: true; preview: ScheduledSendPreview } | { ok: false; error: string };

const IdSchema = z.string().min(1).max(64);
const ControlSchema = z.enum(["pause", "resume", "cancel"]);
/** The bot caps list pages at 100 (`le=100`). */
const PageSchema = z.object({ limit: z.number().int().min(1).max(100), offset: z.number().int().min(0) });

/** The first Zod issue, as a translated `Errors` message. */
async function inputError(error: z.ZodError): Promise<{ ok: false; error: string }> {
  const t = await getTranslations("Errors");
  const key = error.issues[0]?.message ?? "invalidInput";
  return { ok: false, error: t.has(key as "invalidInput") ? t(key as "invalidInput") : t("invalidInput") };
}

async function invalidInput(): Promise<{ ok: false; error: string }> {
  const t = await getTranslations("Errors");
  return { ok: false, error: t("invalidInput") };
}

const path = (botId: string) => `/bots/${botId}/scheduled-sends`;

const CreateSchema = z.object({
  fields: ScheduledSendInputSchema,
  paused: z.boolean(),
  idempotencyKey: z.uuid(),
});

export async function createScheduledSendAction(botId: string, input: unknown): Promise<CreateSendResult> {
  const parsed = CreateSchema.safeParse(input);
  if (!parsed.success) return inputError(parsed.error);
  const { fields, paused, idempotencyKey } = parsed.data;
  try {
    const conn = await getBotConnectionOr404(botId);
    const user = await getCurrentUser();
    const send = await createScheduledSend(conn, {
      ...fields,
      status: paused ? "paused" : "active",
      created_by: (user.name || user.email).slice(0, SCHEDULED_SEND_LIMITS.createdBy),
      idempotency_key: idempotencyKey,
    });
    await writeAudit({
      botId,
      actor: user.email,
      action: "scheduled-send.create",
      // Never the content: a prompt or text is the operator's message, not audit data.
      meta: {
        scheduledSendId: send.id,
        number: send.number,
        contentType: send.content_type,
        audience: send.audience,
        schedule: send.schedule.kind,
      },
    });
    revalidatePath(path(botId));
    return { ok: true, send };
  } catch (err) {
    const failure = toFailure(err);
    return { ok: false, error: failure.message, unknown: failure.timedOut === true };
  }
}

const UpdateSchema = z.object({
  /** The whole form, validated as one (the cross-field rules need every field). */
  fields: ScheduledSendInputSchema,
  /** What the edit changed: only these are PATCHed (see `changedFields`). */
  changed: z.array(ScheduledSendFieldKeySchema).max(16),
});

export async function updateScheduledSendAction(botId: string, id: string, input: unknown): Promise<SendResult> {
  const parsed = UpdateSchema.safeParse(input);
  if (!parsed.success) return inputError(parsed.error);
  if (!IdSchema.safeParse(id).success) return invalidInput();
  const { fields, changed } = parsed.data;
  try {
    const conn = await getBotConnectionOr404(botId);
    const existing = await getScheduledSend(conn, id);
    if (existing.status !== "active" && existing.status !== "paused") return invalidInput();
    // Nothing changed: a PATCH would still recompute the next slot, so just re-read.
    if (changed.length === 0) return { ok: true, send: existing };
    const send = await updateScheduledSend(conn, id, pickFields(fields, changed));
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "scheduled-send.update",
      meta: {
        scheduledSendId: id,
        number: send.number,
        contentType: send.content_type,
        audience: send.audience,
        changed: [...new Set(changed)],
      },
    });
    revalidatePath(path(botId));
    return { ok: true, send };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function controlScheduledSendAction(
  botId: string,
  id: string,
  action: ScheduledSendControl,
): Promise<SendResult> {
  if (!IdSchema.safeParse(id).success || !ControlSchema.safeParse(action).success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    const send = await controlScheduledSend(conn, id, action);
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: `scheduled-send.${action}`,
      meta: { scheduledSendId: id, number: send.number },
    });
    revalidatePath(path(botId));
    return { ok: true, send };
  } catch (err) {
    // A 409 carries the bot's reason, e.g. "Cannot pause a send that is finished".
    return { ok: false, error: toFailure(err).message };
  }
}

export async function runScheduledSendAction(botId: string, id: string): Promise<RunResult> {
  if (!IdSchema.safeParse(id).success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    const run = await runScheduledSend(conn, id);
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "scheduled-send.run",
      meta: { scheduledSendId: id, runId: run.id },
    });
    revalidatePath(path(botId));
    return { ok: true, run };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

const PreviewSchema = z
  .object({
    /** A saved send to preview, or none for a new draft. */
    scheduledSendId: IdSchema.optional(),
    /** The draft: required for a new one; for a saved send, only `changed` of it override the saved fields. */
    fields: ScheduledSendInputSchema.optional(),
    changed: z.array(ScheduledSendFieldKeySchema).max(16).optional(),
    generate: z.boolean(),
    sampleRegion: z.string().trim().min(1).max(200).optional(),
    sampleChatType: ScheduledSendChatTypeSchema.optional(),
  })
  .refine((p) => (p.scheduledSendId ? !p.changed?.length || p.fields : p.fields), { message: "invalidInput" });

/** Sends and saves nothing on the bot, so no audit row. */
export async function previewScheduledSendAction(botId: string, input: unknown): Promise<SendPreviewResult> {
  const parsed = PreviewSchema.safeParse(input);
  if (!parsed.success) return inputError(parsed.error);
  const { scheduledSendId, fields, changed, generate, sampleRegion, sampleChatType } = parsed.data;
  // A saved send unchanged sends only its id: the bot then keeps its schedule and zone, so a
  // finished or past-due one-time send still previews instead of failing "run_at is in the past".
  const overrides = !fields ? {} : scheduledSendId ? pickFields(fields, changed ?? []) : fields;
  try {
    const conn = await getBotConnectionOr404(botId);
    const preview = await previewScheduledSend(conn, {
      ...overrides,
      scheduled_send_id: scheduledSendId,
      generate,
      sample_region: sampleRegion,
      sample_chat_type: sampleChatType,
    });
    return { ok: true, preview };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

// ── Reads (client paging / polling; no audit) ────────────────────────────────

export async function listScheduledSendsAction(
  botId: string,
  status: string | null,
  limit: number,
  offset: number,
): Promise<SendsResult> {
  const parsedStatus = status === null ? undefined : ScheduledSendStatusSchema.safeParse(status);
  const page = PageSchema.safeParse({ limit, offset });
  if ((parsedStatus && !parsedStatus.success) || !page.success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, data: await listScheduledSends(conn, { status: parsedStatus?.data, ...page.data }) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function getScheduledSendAction(botId: string, id: string): Promise<SendResult> {
  if (!IdSchema.safeParse(id).success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, send: await getScheduledSend(conn, id) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function listRunsAction(botId: string, id: string, limit: number, offset: number): Promise<RunsResult> {
  const page = PageSchema.safeParse({ limit, offset });
  if (!IdSchema.safeParse(id).success || !page.success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, data: await listScheduledSendRuns(conn, id, page.data) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function getRunAction(botId: string, runId: string): Promise<RunDetailResult> {
  if (!IdSchema.safeParse(runId).success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, run: await getScheduledSendRun(conn, runId) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
