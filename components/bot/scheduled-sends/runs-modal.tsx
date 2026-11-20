"use client";

import { useFormatter, useTranslations } from "next-intl";
import { startTransition, useCallback, useEffect, useRef, useState, useTransition } from "react";

import { RecipientsModal } from "@/components/bot/broadcasts";
import { Notice } from "@/components/bot/controls";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { Badge, type Tone } from "@/components/primitives";
import { getBroadcastAction } from "@/lib/actions/broadcasts";
import { getRunAction, listRunsAction } from "@/lib/actions/scheduled-sends";
import type {
  Broadcast,
  BroadcastPlatform,
  ScheduledSend,
  ScheduledSendRun,
  ScheduledSendRunDetail,
  ScheduledSendRunStatus,
} from "@/lib/bot-api/schemas";
import { isRunActive } from "@/lib/scheduled-sends-shared";
import { isKnown, parseBotDate } from "@/lib/utils";

const PAGE = 20;
const POLL_MS = 5_000;

export const RUN_TONE: Record<ScheduledSendRunStatus, Tone> = {
  preparing: "info",
  delivering: "accent",
  completed: "ok",
  failed: "bad",
  missed: "warn",
  cancelled: "neutral",
};

/** Documented run error codes; anything else is shown raw. */
export const KNOWN_RUN_ERRORS = [
  "generation_failed",
  "no_recipients",
  "expired",
  "missed",
  "clients_unreachable",
  "send_cancelled",
  "prepare_error",
] as const;

/** One send's runs, newest first; a run opens its per-region texts and its delivery. */
export function RunsModal({
  botId,
  send,
  timeZone,
  onClose,
}: {
  botId: string;
  send: ScheduledSend;
  timeZone: string;
  onClose: () => void;
}) {
  const t = useTranslations("ScheduledSends");
  const tErr = useTranslations("Errors");
  const f = useFormatter();
  const [runs, setRuns] = useState<ScheduledSendRun[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [loading, startLoad] = useTransition();

  const fmtDate = (iso: string | null) =>
    iso ? f.dateTime(parseBotDate(iso), { dateStyle: "medium", timeStyle: "short", timeZone }) : "—";

  const load = useCallback(
    (offset: number) =>
      startLoad(async () => {
        try {
          const res = await listRunsAction(botId, send.id, PAGE, offset);
          if (!res.ok) return void setError(res.error);
          setRuns((cur) => (offset === 0 ? res.data.runs : [...cur, ...res.data.runs]));
          setTotal(res.data.total);
          setError(null);
        } catch {
          setError(tErr("actionFailed"));
        }
      }),
    [botId, send.id, tErr],
  );

  useEffect(() => load(0), [load]);

  return (
    <Modal open onClose={onClose} title={t("runsTitle", { number: send.number, name: send.name })} width={820}>
      {error && (
        <Notice tone="bad" icon="alertCircle">
          {error}
        </Notice>
      )}
      {runs.length === 0 && !loading && !error && (
        <div className="py-8 text-center text-[13px] text-[var(--fg-3)]">{t("noRuns")}</div>
      )}
      <div className="divide-y divide-[var(--line)]">
        {runs.map((r) => (
          <div key={r.id}>
            <button
              type="button"
              onClick={() => setOpenRun(openRun === r.id ? null : r.id)}
              className="flex w-full flex-wrap items-center justify-between gap-2 py-2.5 text-left"
            >
              <span className="flex flex-wrap items-center gap-2">
                <Icon name={openRun === r.id ? "chevronDown" : "chevronRight"} size={12} className="text-[var(--fg-3)]" />
                <Badge tone={RUN_TONE[r.status]}>{t(`runStatus.${r.status}`)}</Badge>
                <span className="font-mono text-[12px]">{fmtDate(r.scheduled_for)}</span>
                <span className="text-[11.5px] text-[var(--fg-3)]">{t(`trigger.${r.trigger}`)}</span>
                {r.error && <RunError code={r.error} />}
              </span>
              <span className="font-mono text-[11.5px] text-[var(--fg-2)]">
                {t("runCounts", { sent: r.counts.sent, total: r.counts.total, failed: r.counts.failed, skipped: r.counts.skipped })}
              </span>
            </button>
            {openRun === r.id && (
              <RunDetail botId={botId} runId={r.id} fmtDate={fmtDate} onUpdate={(next) => setRuns((cur) => cur.map((x) => (x.id === next.id ? next : x)))} />
            )}
          </div>
        ))}
      </div>
      {runs.length < total && (
        <div className="mt-3 flex justify-center">
          <Button variant="ghost" size="sm" loading={loading} onClick={() => load(runs.length)}>
            {t("loadMore")}
          </Button>
        </div>
      )}
    </Modal>
  );
}

export function RunError({ code }: { code: string }) {
  const t = useTranslations("ScheduledSends");
  return <span className="text-[11.5px] text-rose-300">{isKnown(KNOWN_RUN_ERRORS, code) ? t(`runError.${code}`) : code}</span>;
}

/** A run's texts per region / chat type and its delivery; polled while the run works. */
function RunDetail({
  botId,
  runId,
  fmtDate,
  onUpdate,
}: {
  botId: string;
  runId: string;
  fmtDate: (iso: string | null) => string;
  onUpdate: (run: ScheduledSendRun) => void;
}) {
  const t = useTranslations("ScheduledSends");
  const tB = useTranslations("Broadcasts");
  const tErr = useTranslations("Errors");
  const [run, setRun] = useState<ScheduledSendRunDetail | null>(null);
  const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRecipients, setShowRecipients] = useState(false);
  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  const fetchRun = useCallback(async () => {
    try {
      const res = await getRunAction(botId, runId);
      if (!res.ok) return setError(res.error);
      setRun(res.run);
      setError(null);
      onUpdateRef.current(res.run);
      if (res.run.broadcast_id) {
        const b = await getBroadcastAction(botId, res.run.broadcast_id);
        if (b.ok) setBroadcast(b.broadcast);
      }
    } catch {
      setError(tErr("actionFailed"));
    }
  }, [botId, runId, tErr]);

  useEffect(() => {
    startTransition(fetchRun);
  }, [fetchRun]);

  const active = run ? isRunActive(run.status) : false;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void fetchRun();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [active, fetchRun]);

  if (error) return <div className="pb-3 pl-5 font-mono text-[12px] text-rose-300">{error}</div>;
  if (!run) {
    return (
      <div className="flex items-center gap-2 pb-3 pl-5 text-[12px] text-[var(--fg-3)]">
        <Icon name="loader" size={12} className="spin" /> {t("loading")}
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-4 pl-5">
      <div className="flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-[11px] text-[var(--fg-3)]">
        <span>{t("runCreated", { date: fmtDate(run.created_at) })}</span>
        {run.started_at && <span>{t("runStarted", { date: fmtDate(run.started_at) })}</span>}
        {run.finished_at && <span>{t("runFinished", { date: fmtDate(run.finished_at) })}</span>}
        {active && <span className="text-[#a8c0ff]">· {t("live")}</span>}
      </div>

      {run.texts.length > 0 && (
        <div className="space-y-2">
          {run.texts.map((x, i) => (
            <div key={`${x.region ?? "-"}:${x.chat_type}:${i}`} className="rounded-lg border border-[var(--line)] bg-[var(--bg-2)]/40 px-3 py-2">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">
                {x.region ?? t("noRegion")} · {t(`chatType.${x.chat_type}`)}
              </div>
              {x.text ? (
                <div className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed">{x.text}</div>
              ) : (
                <RunError code={x.error ?? "generation_failed"} />
              )}
            </div>
          ))}
        </div>
      )}

      {broadcast && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] px-3 py-2">
          <span className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="text-[var(--fg-2)]">{t("delivery")}</span>
            <Badge>{tB(`status.${broadcast.status}`)}</Badge>
            {broadcast.pause_reason && <span className="text-[#fcd34d]">{broadcast.pause_reason}</span>}
            <span className="font-mono text-[11.5px] text-[var(--fg-2)]">
              {tB("progress", {
                done: broadcast.counts.sent + broadcast.counts.failed + broadcast.counts.skipped,
                total: broadcast.counts.total,
              })}
            </span>
          </span>
          <Button size="xs" variant="ghost" icon="users" onClick={() => setShowRecipients(true)}>
            {tB("recipients")}
          </Button>
        </div>
      )}
      {showRecipients && broadcast && (
        <RecipientsModal
          botId={botId}
          broadcast={broadcast}
          onClose={() => setShowRecipients(false)}
          fmtDate={fmtDate}
          platformLabel={(p: BroadcastPlatform) => tB(`platform.${p}`)}
        />
      )}
    </div>
  );
}
