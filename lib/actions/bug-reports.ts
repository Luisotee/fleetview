"use server";

import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { getBotConnectionOr404 } from "./_shared";
import {
  BUG_REPORT_NOTE_MAX,
  BugReportSourceSchema,
  BugReportStatusSchema,
  deleteBugReport,
  getBugReport,
  listBugReports,
  toFailure,
  updateBugReport,
  type BugReportDetail,
  type BugReportsResponse,
} from "@/lib/bot-api";
import { getCurrentUser } from "@/lib/current-user";
import { writeAudit } from "@/lib/registry";

const ListSchema = z.object({
  status: BugReportStatusSchema.nullable(),
  source: BugReportSourceSchema.nullable(),
  limit: z.number().int().min(1).max(200),
  offset: z.number().int().min(0),
});

const UpdateSchema = z.object({
  status: BugReportStatusSchema,
  // Omitted = leave the note alone; null = clear it.
  resolutionNote: z.string().max(BUG_REPORT_NOTE_MAX).nullable().optional(),
});

export type BugReportsResult = { ok: true; data: BugReportsResponse } | { ok: false; error: string };
export type BugReportResult = { ok: true; report: BugReportDetail } | { ok: false; error: string };
export type DeleteBugReportResult = { ok: true } | { ok: false; error: string };

async function invalidInput(): Promise<{ ok: false; error: string }> {
  const t = await getTranslations("Errors");
  return { ok: false, error: t("invalidInput") };
}

// Unlike the other actions, these mutations don't revalidatePath: the tab patches its
// own state from the response (a revalidate would re-fetch the list only to discard
// it), and the Fleet page is force-dynamic with no client router cache, so it re-reads
// the open counts on every visit anyway.

export async function updateBugReportAction(
  botId: string,
  reportId: string,
  input: unknown,
): Promise<BugReportResult> {
  const parsed = UpdateSchema.safeParse(input);
  if (!reportId || !parsed.success) return invalidInput();
  const { status, resolutionNote } = parsed.data;
  try {
    const conn = await getBotConnectionOr404(botId);
    const report = await updateBugReport(conn, reportId, {
      status,
      ...(resolutionNote !== undefined && { resolution_note: resolutionNote }),
    });
    const user = await getCurrentUser();
    // No note text in meta: it may quote the user's chat.
    await writeAudit({
      botId,
      actor: user.email,
      action: "bug-report.update",
      meta: { reportId, status, noteChanged: resolutionNote !== undefined },
    });
    return { ok: true, report };
  } catch (err) {
    const failure = toFailure(err);
    if (failure.kind === "http" && failure.status === 409) {
      const t = await getTranslations("BugReports");
      return { ok: false, error: t("conflict") };
    }
    return { ok: false, error: failure.message };
  }
}

export async function deleteBugReportAction(botId: string, reportId: string): Promise<DeleteBugReportResult> {
  if (!reportId) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    await deleteBugReport(conn, reportId);
    const user = await getCurrentUser();
    await writeAudit({ botId, actor: user.email, action: "bug-report.delete", meta: { reportId } });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

// ── Reads (filtering / paging / detail; no audit) ────────────────────────────

export async function listBugReportsAction(botId: string, input: unknown): Promise<BugReportsResult> {
  const parsed = ListSchema.safeParse(input);
  if (!parsed.success) return invalidInput();
  const { status, source, limit, offset } = parsed.data;
  try {
    const conn = await getBotConnectionOr404(botId);
    const data = await listBugReports(conn, {
      status: status ?? undefined,
      source: source ?? undefined,
      limit,
      offset,
    });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function getBugReportAction(botId: string, reportId: string): Promise<BugReportResult> {
  if (!reportId) return invalidInput();
  try {
    const conn = await getBotConnectionOr404(botId);
    return { ok: true, report: await getBugReport(conn, reportId) };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
