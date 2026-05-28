"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { IconButton } from "@/components/button";
import { Modal } from "@/components/modal";
import { KPI, StatusBadge } from "@/components/primitives";
import { deleteKbAction, uploadKbAction } from "@/lib/actions/kb";
import type { KbDocument } from "@/lib/bot-api";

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
  if (status === "completed") return <StatusBadge status="healthy" label="Ready" compact />;
  if (status === "failed") return <StatusBadge status="down" label="Failed" compact />;
  if (status === "partial") return <StatusBadge status="degraded" label="Partial" compact />;
  if (status === "processing") {
    return (
      <span
        className="inline-flex items-center gap-2 rounded-full text-[11.5px] font-medium uppercase tracking-wider text-sky-300"
        style={{ background: "rgba(96,165,250,0.10)", padding: "3px 10px" }}
      >
        <Icon name="loader" size={11} className="spin" />
        Processing
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full text-[11.5px] font-medium uppercase tracking-wider text-[var(--fg-2)]"
      style={{ background: "rgba(255,255,255,0.04)", padding: "3px 10px" }}
    >
      <Icon name="clock" size={11} />
      Pending
    </span>
  );
}

/** Phone-only compact stat tile (the desktop KPI labels are too long 3-up). */
function KbTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card px-3 py-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">{label}</div>
      <div className="mt-0.5 font-mono text-[18px] font-semibold tabular-nums tracking-tight">{value}</div>
      <div className="mt-0.5 truncate text-[10px] text-[var(--fg-3)]">{sub}</div>
    </div>
  );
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
  const fileRef = useRef<HTMLInputElement>(null);

  const docs = initial;
  const counts = docs.reduce<Record<string, number>>((a, d) => {
    a[d.status] = (a[d.status] ?? 0) + 1;
    return a;
  }, {});
  const totalChunks = docs.reduce((s, d) => s + (d.chunk_count || 0), 0);
  const totalBytes = docs.reduce((s, d) => s + (d.file_size_bytes || 0), 0);

  const onPick = () => fileRef.current?.click();

  const onFile = (file: File | undefined) => {
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    startUpload(async () => {
      const res = await uploadKbAction(botId, form);
      if (res.ok) {
        toast.success(res.message || "Upload accepted — processing in background");
        router.refresh();
      } else {
        toast.error(res.error);
      }
      if (fileRef.current) fileRef.current.value = "";
    });
  };

  const reallyDelete = () => {
    if (!pendingDelete) return;
    const doc = pendingDelete;
    startDelete(async () => {
      const res = await deleteKbAction(botId, doc.id);
      if (res.ok) {
        toast.success(`Removed "${doc.original_filename}"`);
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
        <KbTile label="Total" value={total.toLocaleString()} sub="documents" />
        <KbTile label="Ready" value={(counts.completed ?? 0).toLocaleString()} sub="indexed" />
        <KbTile label="Queue" value={(counts.processing ?? 0).toLocaleString()} sub="processing" />
      </div>
      {/* Desktop: KPI cards. */}
      <div className="mb-5 hidden grid-cols-2 gap-3 md:grid lg:grid-cols-3">
        <KPI
          label="Documents"
          value={total.toLocaleString()}
          sublabel={`${counts.completed ?? 0} ready · ${counts.processing ?? 0} processing · ${counts.failed ?? 0} failed`}
          icon="fileText"
        />
        <KPI label="Total chunks" value={totalChunks.toLocaleString()} sublabel="across ready docs" icon="cpu" />
        <KPI label="Storage" value={fmtBytes(totalBytes)} sublabel="raw PDFs" icon="database" />
      </div>

      {/* Dropzone */}
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      <button
        onClick={onPick}
        disabled={uploading}
        className="card w-full cursor-pointer text-left transition-all hover:border-[var(--line-2)]"
        style={{ borderStyle: "dashed" }}
      >
        <div className="flex items-center justify-between gap-4 p-4 md:gap-5 md:p-5">
          <div className="flex items-center gap-3 md:gap-4">
            <div className="rounded-xl p-3" style={{ background: "rgba(91,140,255,0.10)", border: "1px solid rgba(91,140,255,0.25)" }}>
              <Icon name={uploading ? "loader" : "upload"} size={18} className={`text-[#a8c0ff] ${uploading ? "spin" : ""}`} />
            </div>
            <div>
              <div className="text-[14px] font-semibold tracking-tight">Upload PDF</div>
              <div className="mt-0.5 text-[12.5px] text-[var(--fg-2)]">
                {uploading ? "Uploading…" : "Tap to select a PDF. Parsed and indexed asynchronously."}
              </div>
            </div>
          </div>
          <span className="btn btn-primary shrink-0">
            <Icon name="plus" size={14} /> Select file
          </span>
        </div>
      </button>

      {/* Documents table */}
      <div className="card mt-5 overflow-hidden">
        <div className="hairline-b flex items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <h3 className="text-[13.5px] font-semibold tracking-tight">Documents</h3>
            <span className="font-mono text-[11.5px] text-[var(--fg-3)]">{total.toLocaleString()}</span>
          </div>
        </div>
        {/* Phones: document cards (the table overflows on small screens). */}
        <div className="md:hidden">
          {docs.length === 0 && (
            <div className="px-4 py-10 text-center text-[12.5px] text-[var(--fg-3)]">
              No documents yet. Upload a PDF to build the knowledge base.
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
                      {doc.chunk_count.toLocaleString()} chunks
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
              <IconButton icon="trash" title="Delete" size={28} onClick={() => setPendingDelete(doc)} />
            </div>
          ))}
        </div>

        {/* Desktop: full table. */}
        <div className="scroll hidden overflow-x-auto md:block">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="bg-[var(--bg-2)]/30 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                <th className="px-4 py-2 text-left">File</th>
                <th className="px-3 py-2 text-right">Chunks</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-left">Uploaded</th>
                <th className="px-3 py-2 text-right">Size</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {docs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[12.5px] text-[var(--fg-3)]">
                    No documents yet. Upload a PDF to build the knowledge base.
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
                      doc.chunk_count.toLocaleString()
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
                    <IconButton icon="trash" title="Delete" size={28} onClick={() => setPendingDelete(doc)} />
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
        title="Remove document"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPendingDelete(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="danger" icon="trash" onClick={reallyDelete} disabled={deleting}>
              {deleting ? "Removing…" : "Remove document"}
            </Button>
          </>
        }
      >
        <div className="text-[13px] leading-relaxed text-[var(--fg-1)]">
          Remove <strong className="text-[var(--fg-0)]">{pendingDelete?.original_filename}</strong> from the
          knowledge base? The bot will lose access to its content and its chunks will be deleted.
        </div>
      </Modal>
    </div>
  );
}
