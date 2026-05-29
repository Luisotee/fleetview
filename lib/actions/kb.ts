"use server";

import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";

import { deleteKb, getBotConnectionOr404, toFailure, uploadKb } from "./_shared";
import { getCurrentUser } from "@/lib/current-user";
import { writeAudit } from "@/lib/registry";

export type KbResult = { ok: true; message: string } | { ok: false; error: string };

export async function uploadKbAction(botId: string, formData: FormData): Promise<KbResult> {
  const t = await getTranslations("Errors");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: t("pdfRequired") };
  }
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    return { ok: false, error: t("pdfOnly") };
  }
  try {
    const conn = await getBotConnectionOr404(botId);
    const res = await uploadKb(conn, file);
    const user = await getCurrentUser();
    await writeAudit({
      botId,
      actor: user.email,
      action: "kb.upload",
      meta: { filename: file.name, document_id: res.document_id },
    });
    revalidatePath(`/bots/${botId}/knowledge`);
    return { ok: true, message: res.message };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}

export async function deleteKbAction(botId: string, documentId: string): Promise<KbResult> {
  try {
    const conn = await getBotConnectionOr404(botId);
    const res = await deleteKb(conn, documentId);
    const user = await getCurrentUser();
    await writeAudit({ botId, actor: user.email, action: "kb.delete", meta: { document_id: documentId } });
    revalidatePath(`/bots/${botId}/knowledge`);
    return { ok: true, message: res.message };
  } catch (err) {
    return { ok: false, error: toFailure(err).message };
  }
}
