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
import { ScheduledSendInputSchema } from "@/lib/scheduled-sends-shared";

export type SendResult = { ok: true; send: ScheduledSend } | { ok: false; error: string };
/** `unknown` = we stopped waiting after the request went out; retry with the SAME key. */
export type CreateSendResult = { ok: true; send: ScheduledSend } | { ok: false; error: string; unknown?: boolean };
export type SendsResult = { ok: true; data: ScheduledSendsResponse } | { ok: false; error: string };
export type RunResult = { ok: true; run: ScheduledSendRun } | { ok: false; error: string };
export type RunsResult = { ok: true; data: ScheduledSendRunsResponse } | { ok: false; error: string };
export type RunDetailResult = { ok: true; run: ScheduledSendRunDetail } | { ok: false; error: string };
export type SendPreviewResult = { ok: true; preview: ScheduledSendPreview } | { ok: false; error: string };

const IdSchema = z.string().min(1).max(64);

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

export async function updateScheduledSendAction(botId: string, id: string, input: unknown): Promise<SendResult> {
  const parsed = ScheduledSendInputSchema.safeParse(input);
  if (!parsed.success) return inputError(parsed.error);
  if (!IdSchema.safeParse(id).success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    const send = await updateScheduledSend(conn, id, parsed.data);
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "scheduled-send.update",
      meta: { scheduledSendId: id, number: send.number, contentType: send.content_type, audience: send.audience },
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
  if (!IdSchema.safeParse(id).success || !["pause", "resume", "cancel"].includes(action)) return invalidInput();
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

const PreviewSchema = z.object({
  /** A saved send to preview (the draft fields below override it), or none for a new draft. */
  scheduledSendId: IdSchema.optional(),
  fields: ScheduledSendInputSchema,
  generate: z.boolean(),
  sampleRegion: z.string().trim().min(1).max(200).optional(),
  sampleChatType: ScheduledSendChatTypeSchema.optional(),
});

/** Sends and saves nothing on the bot, so no audit row. */
export async function previewScheduledSendAction(botId: string, input: unknown): Promise<SendPreviewResult> {
  const parsed = PreviewSchema.safeParse(input);
  if (!parsed.success) return inputError(parsed.error);
  const { scheduledSendId, fields, generate, sampleRegion, sampleChatType } = parsed.data;
  try {
    const conn = await getBotConnectionOr404(botId);
    const preview = await previewScheduledSend(conn, {
      ...fields,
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
  if (parsedStatus && !parsedStatus.success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, data: await listScheduledSends(conn, { status: parsedStatus?.data, limit, offset }) };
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
  if (!IdSchema.safeParse(id).success) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, data: await listScheduledSendRuns(conn, id, { limit, offset }) };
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
