"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { IconButton } from "@/components/button";
import { Modal } from "@/components/modal";
import { KPI, MiniStat, StatusBadge } from "@/components/primitives";
import { deleteKbAction, uploadKbBatchAction } from "@/lib/actions/kb";
import type { KbDocument, KbFileUploadResult } from "@/lib/bot-api";
import {
  KB_MAX_BATCH_BYTES,
  KB_MAX_BATCH_FILES,
  KB_MAX_FILE_SIZE_BYTES,
} from "@/lib/bots-shared";

function fmtBytes(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtDate(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "—";
}

function KbStatusBadge({ status }: { status: KbDocument["status"] }) {
  const t = useTranslations("Knowledge");
  if (status === "completed") return <StatusBadge status="healthy" label={t("statusReady")} compact />;
  if (status === "failed") return <StatusBadge status="down" label={t("statusFailed")} compact />;
  if (status === "partial") return <StatusBadge status="degraded" label={t("statusPartial")} compact />;
  if (status === "processing") {
    return (
      <span
        className="inline-flex items-center gap-2 rounded-full text-[11.5px] font-medium uppercase tracking-wider text-sky-300"
        style={{ background: "rgba(96,165,250,0.10)", padding: "3px 10px" }}
      >
        <Icon name="loader" size={11} className="spin" />
        {t("statusProcessing")}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full text-[11.5px] font-medium uppercase tracking-wider text-[var(--fg-2)]"
      style={{ background: "rgba(255,255,255,0.04)", padding: "3px 10px" }}
    >
      <Icon name="clock" size={11} />
      {t("statusPending")}
    </span>
  );
}

/**
 * Split a selection into request-sized groups. Each group stays under
 * KB_MAX_BATCH_BYTES so the Server Action body clears next.config's 55MB cap; a
 * file larger than the budget still gets a group of its own rather than being lost.
 */
function chunkFiles(files: File[]): File[][] {
  const chunks: File[][] = [];
  let current: File[] = [];
  let size = 0;
  for (const file of files) {
    if (current.length > 0 && (size + file.size > KB_MAX_BATCH_BYTES || current.length >= KB_MAX_BATCH_FILES)) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(file);
    size += file.size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export function KnowledgeBase({
  botId,
  initial,
  total,
}: {
  botId: string;
  initial: KbDocument[];
  total: number;
}) {
  const router = useRouter();
  const [uploading, startUpload] = useTransition();
  const [pendingDelete, setPendingDelete] = useState<KbDocument | null>(null);
  const [deleting, startDelete] = useTransition();
  const [results, setResults] = useState<KbFileUploadResult[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const fileRef = useRef<HTMLInputElement>(null);
  const t = useTranslations("Knowledge");
  const common = useTranslations("Common");
  const f = useFormatter();

  const docs = initial;
  const counts = docs.reduce<Record<string, number>>((a, d) => {
    a[d.status] = (a[d.status] ?? 0) + 1;
    return a;
  }, {});
  const totalChunks = docs.reduce((s, d) => s + (d.chunk_count || 0), 0);
  const totalBytes = docs.reduce((s, d) => s + (d.file_size_bytes || 0), 0);

  const onPick = () => fileRef.current?.click();

  const onFiles = (picked: File[]) => {
    if (picked.length === 0) return;

    // Reject locally what the bot would reject anyway, so a bad file never costs a request.
    const rejected: KbFileUploadResult[] = [];
    const sendable: File[] = [];
    for (const file of picked) {
      if (!file.name.toLowerCase().endsWith(".pdf")) {
        rejected.push({ filename: file.name, status: "rejected", error: t("notPdf") });
      } else if (file.size > KB_MAX_FILE_SIZE_BYTES) {
        rejected.push({
          filename: file.name,
          status: "rejected",
          error: t("fileTooLarge", { max: KB_MAX_FILE_SIZE_BYTES / (1024 * 1024) }),
        });
      } else {
        sendable.push(file);
      }
    }

    setResults(rejected);
    setProgress({ done: 0, total: picked.length - sendable.length });
    if (sendable.length === 0) {
      if (fileRef.current) fileRef.current.value = "";
      toast.error(t("batchSummary", { accepted: 0, rejected: rejected.length }));
      return;
    }

    const chunks = chunkFiles(sendable);
    setProgress({ done: rejected.length, total: picked.length });

    startUpload(async () => {
      const collected: KbFileUploadResult[] = [...rejected];
      let done = rejected.length;
      for (const chunk of chunks) {
        const form = new FormData();
        for (const file of chunk) form.append("files", file);
        try {
          const res = await uploadKbBatchAction(botId, form);
          if (res.ok) {
            collected.push(...res.results);
          } else {
            // One chunk failing shouldn't strand the others — mark it and keep going.
            collected.push(
              ...chunk.map((f): KbFileUploadResult => ({
                filename: f.name,
                status: "rejected",
                error: res.error,
              })),
            );
          }
        } catch (err) {
          console.error("KB batch upload failed", err);
          collected.push(
            ...chunk.map((f): KbFileUploadResult => ({
              filename: f.name,
              status: "rejected",
              error: t("uploadFailed"),
            })),
          );
        }
        done += chunk.length;
        setResults([...collected]);
        setProgress({ done, total: picked.length });
      }

      if (fileRef.current) fileRef.current.value = "";
      const accepted = collected.filter((r) => r.status === "accepted").length;
      const failed = collected.length - accepted;
      if (failed === 0) {
        toast.success(t("batchAllAccepted", { accepted }));
      } else {
        toast.warning(t("batchSummary", { accepted, rejected: failed }));
      }
      router.refresh();
    });
  };

  const reallyDelete = () => {
    if (!pendingDelete) return;
    const doc = pendingDelete;
    startDelete(async () => {
      const res = await deleteKbAction(botId, doc.id);
      if (res.ok) {
        toast.success(t("removedToast", { name: doc.original_filename }));
        setPendingDelete(null);
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      {/* Phones: compact 3-up stats. */}
      <div className="mb-4 grid grid-cols-3 gap-2 md:hidden">
        <MiniStat label={t("miniTotal")} value={f.number(total)} sub={t("miniTotalSub")} />
        <MiniStat label={t("miniReady")} value={f.number(counts.completed ?? 0)} sub={t("miniReadySub")} />
        <MiniStat label={t("miniQueue")} value={f.number(counts.processing ?? 0)} sub={t("miniQueueSub")} />
      </div>
      {/* Desktop: KPI cards. */}
      <div className="mb-5 hidden grid-cols-2 gap-3 md:grid lg:grid-cols-3">
        <KPI
          label={t("kpiDocuments")}
          value={f.number(total)}
          sublabel={t("kpiDocsSub", {
            completed: counts.completed ?? 0,
            processing: counts.processing ?? 0,
            failed: counts.failed ?? 0,
          })}
          icon="fileText"
        />
        <KPI label={t("kpiTotalChunks")} value={f.number(totalChunks)} sublabel={t("kpiChunksSub")} icon="cpu" />
        <KPI label={t("kpiStorage")} value={fmtBytes(totalBytes)} sublabel={t("kpiStorageSub")} icon="database" />
      </div>

      {/* Dropzone */}
      <input
        ref={fileRef}
        type="file"
        multiple
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => onFiles(Array.from(e.target.files ?? []))}
      />
      <button
        onClick={onPick}
        disabled={uploading}
        className={`card w-full cursor-pointer text-left ${uploading ? "" : "card-interactive"}`}
        style={{ borderStyle: "dashed" }}
      >
        <div className="flex items-center justify-between gap-4 p-4 md:gap-5 md:p-5">
          <div className="flex items-center gap-3 md:gap-4">
            <div className="rounded-xl p-3" style={{ background: "rgba(91,140,255,0.10)", border: "1px solid rgba(91,140,255,0.25)" }}>
              <Icon name={uploading ? "loader" : "upload"} size={18} className={`text-[#a8c0ff] ${uploading ? "spin" : ""}`} />
            </div>
            <div>
              <div className="text-[14px] font-semibold tracking-tight">{t("uploadTitle")}</div>
              <div className="mt-0.5 text-[12.5px] text-[var(--fg-2)]">
                {!uploading
                  ? t("uploadHint")
                  : progress.total > 1
                    ? t("uploadingProgress", { done: progress.done, total: progress.total })
                    : t("uploading")}
              </div>
            </div>
          </div>
          <span className="btn btn-primary shrink-0">
            <Icon name="plus" size={14} /> {t("selectFile")}
          </span>
        </div>
      </button>

      {/* Per-file outcome of the last batch. */}
      {results.length > 0 && (
        <div className="card mt-5 overflow-hidden">
          <div className="hairline-b flex items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-3">
              <h3 className="text-[13.5px] font-semibold tracking-tight">{t("batchResults")}</h3>
              <span className="font-mono text-[11.5px] text-[var(--fg-3)]">
                {f.number(results.length)}
              </span>
            </div>
            <Button variant="ghost" onClick={() => setResults([])} disabled={uploading}>
              {t("dismissResults")}
            </Button>
          </div>
          {results.map((r, i) => (
            <div
              key={`${r.filename}-${i}`}
              className="hairline-b flex items-start justify-between gap-3 px-4 py-2.5 last:border-b-0 md:px-5"
            >
              <div className="min-w-0">
                <div className="break-words text-[12.5px] font-medium leading-snug">{r.filename}</div>
                {r.status === "rejected" && r.error && (
                  <div className="mt-1 font-mono text-[11px] leading-snug text-rose-300/90">
                    <Icon name="alert" size={11} className="mr-1 inline -translate-y-px" />
                    {r.error}
                  </div>
                )}
              </div>
              <div className="shrink-0">
                {r.status === "accepted" ? (
                  <StatusBadge status="healthy" label={t("resultAccepted")} compact />
                ) : (
                  <StatusBadge status="down" label={t("resultRejected")} compact />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Documents table */}
      <div className="card mt-5 overflow-hidden">
        <div className="hairline-b flex items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <h3 className="text-[13.5px] font-semibold tracking-tight">{t("documents")}</h3>
            <span className="font-mono text-[11.5px] text-[var(--fg-3)]">{f.number(total)}</span>
          </div>
        </div>
        {/* Phones: document cards (the table overflows on small screens). */}
        <div className="md:hidden">
          {docs.length === 0 && (
            <div className="px-4 py-10 text-center text-[12.5px] text-[var(--fg-3)]">
              {t("emptyDocs")}
            </div>
          )}
          {docs.map((doc) => (
            <div key={doc.id} className="hairline-b flex items-start gap-2.5 px-4 py-3 last:border-b-0">
              <div
                className="shrink-0 rounded-md p-2"
                style={{ background: "rgba(239,107,107,0.10)", color: "#fca5a5" }}
              >
                <Icon name="pdf" size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="break-words text-[12.5px] font-semibold leading-snug">
                  {doc.original_filename}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <KbStatusBadge status={doc.status} />
                  {(doc.status === "completed" || doc.status === "partial") && (
                    <span className="font-mono text-[10.5px] text-[var(--fg-3)]">
                      {t("chunksCount", { count: doc.chunk_count })}
                    </span>
                  )}
                  <span className="font-mono text-[10.5px] text-[var(--fg-3)]">
                    {fmtBytes(doc.file_size_bytes)}
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--fg-3)]">{fmtDate(doc.upload_date)}</span>
                </div>
                {doc.error_message && (
                  <div className="mt-1 font-mono text-[11px] leading-snug text-rose-300/90">
                    <Icon name="alert" size={11} className="mr-1 inline -translate-y-px" />
                    {doc.error_message}
                  </div>
                )}
              </div>
              <IconButton icon="trash" title={t("delete")} size={28} onClick={() => setPendingDelete(doc)} />
            </div>
          ))}
        </div>

        {/* Desktop: full table. */}
        <div className="scroll hidden overflow-x-auto md:block">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="bg-[var(--bg-2)]/30 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                <th className="px-4 py-2 text-left">{t("colFile")}</th>
                <th className="px-3 py-2 text-right">{t("colChunks")}</th>
                <th className="px-3 py-2 text-left">{t("colStatus")}</th>
                <th className="px-3 py-2 text-left">{t("colUploaded")}</th>
                <th className="px-3 py-2 text-right">{t("colSize")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {docs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[12.5px] text-[var(--fg-3)]">
                    {t("emptyDocs")}
                  </td>
                </tr>
              )}
              {docs.map((doc) => (
                <tr key={doc.id} className="transition-colors hover:bg-[var(--bg-2)]/50">
                  <td className="px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="shrink-0 rounded-md p-2" style={{ background: "rgba(239,107,107,0.10)", color: "#fca5a5" }}>
                        <Icon name="pdf" size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="max-w-[440px] truncate text-[13px] font-semibold">{doc.original_filename}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--fg-3)]">{doc.id}</div>
                        {doc.error_message && (
                          <div className="mt-1 max-w-[520px] font-mono text-[11.5px] leading-snug text-rose-300/90">
                            <Icon name="alert" size={11} className="mr-1 inline -translate-y-px" />
                            {doc.error_message}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-[var(--fg-1)]">
                    {doc.status === "completed" || doc.status === "partial" ? (
                      f.number(doc.chunk_count)
                    ) : (
                      <span className="text-[var(--fg-3)]">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <KbStatusBadge status={doc.status} />
                  </td>
                  <td className="px-3 py-3 font-mono text-[12px] text-[var(--fg-2)]">{fmtDate(doc.upload_date)}</td>
                  <td className="px-3 py-3 text-right font-mono text-[12px] text-[var(--fg-2)]">
                    {fmtBytes(doc.file_size_bytes)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <IconButton icon="trash" title={t("delete")} size={28} onClick={() => setPendingDelete(doc)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        title={t("removeTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPendingDelete(null)} disabled={deleting}>
              {common("cancel")}
            </Button>
            <Button variant="danger" icon="trash" onClick={reallyDelete} loading={deleting}>
              {deleting ? common("removing") : t("removeDoc")}
            </Button>
          </>
        }
      >
        <div className="text-[13px] leading-relaxed text-[var(--fg-1)]">
          {t.rich("removeConfirm", {
            name: pendingDelete?.original_filename ?? "",
            strong: (chunks) => <strong className="text-[var(--fg-0)]">{chunks}</strong>,
          })}
        </div>
      </Modal>
    </div>
  );
}
