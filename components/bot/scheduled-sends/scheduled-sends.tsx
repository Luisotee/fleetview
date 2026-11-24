"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { RunError, RunsModal, RUN_TONE } from "@/components/bot/scheduled-sends/runs-modal";
import { SendEditor } from "@/components/bot/scheduled-sends/send-editor";
import { SendPreview } from "@/components/bot/scheduled-sends/send-preview";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { Badge, EmptyState, type Tone } from "@/components/primitives";
import {
  controlScheduledSendAction,
  getScheduledSendAction,
  listScheduledSendsAction,
  runScheduledSendAction,
} from "@/lib/actions/scheduled-sends";
import type { ScheduledSendControl } from "@/lib/bot-api";
import type {
  BroadcastPlatformsResponse,
  ScheduledSend,
  ScheduledSendStatus,
  WeeklyRecapSummary,
} from "@/lib/bot-api/schemas";
import { pickTimeZone } from "@/lib/broadcast-eta";
import {
  changedFields,
  formFromSend,
  inputFromForm,
  isRunActive,
  weekdayDate,
  type ScheduledSendForm,
} from "@/lib/scheduled-sends-shared";
import { cn, parseBotDate } from "@/lib/utils";

const POLL_MS = 5_000;
const FILTERS: (ScheduledSendStatus | null)[] = [null, "active", "paused", "finished", "cancelled"];

const STATUS_TONE: Record<ScheduledSendStatus, Tone> = {
  active: "ok",
  paused: "warn",
  finished: "neutral",
  cancelled: "neutral",
};

const CONTROL_TOAST = {
  pause: "pausedToast",
  resume: "resumedToast",
  cancel: "cancelledToast",
} as const satisfies Record<ScheduledSendControl, string>;

type Editing = { send: ScheduledSend | null } | null;
type Previewing = { form: ScheduledSendForm; base?: ScheduledSendForm; id?: string; timeZone: string } | null;

const upsert = (items: ScheduledSend[], next: ScheduledSend) =>
  items.some((s) => s.id === next.id) ? items.map((s) => (s.id === next.id ? next : s)) : [next, ...items];

/**
 * "Envios programados": fixed texts or agent prompts sent once or on a schedule, delivered
 * through the broadcast pipeline. The weekly recap is shown read-only (it keeps its own
 * settings). Times render in each send's zone; new sends use the bot's.
 */
export function ScheduledSends({
  botId,
  initial,
  total: initialTotal,
  pageSize,
  weeklyRecap,
  regions,
  regionFilter,
  timeZone,
  platforms,
}: {
  botId: string;
  initial: ScheduledSend[];
  total: number;
  pageSize: number;
  weeklyRecap: WeeklyRecapSummary;
  regions: string[];
  /** False when the bot can't filter by region: no Regions field, no sample region. */
  regionFilter: boolean;
  /** The zone a new send is created in. */
  timeZone: string;
  platforms: BroadcastPlatformsResponse["platforms"];
}) {
  const t = useTranslations("ScheduledSends");
  const tErr = useTranslations("Errors");
  const common = useTranslations("Common");
  const [items, setItems] = useState(initial);
  const [total, setTotal] = useState(initialTotal);
  const [filter, setFilter] = useState<ScheduledSendStatus | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [previewing, setPreviewing] = useState<Previewing>(null);
  const [runsOf, setRunsOf] = useState<ScheduledSend | null>(null);
  const [confirmRun, setConfirmRun] = useState<ScheduledSend | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<ScheduledSend | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, startLoad] = useTransition();

  /**
   * Put a fresh copy of a send into the list under the active filter: kept or added while it
   * matches, dropped (and `total` with it) once it doesn't, so "Load more" offsets stay right.
   */
  const place = (next: ScheduledSend, created = false) => {
    const matches = filter === null || next.status === filter;
    if (matches) {
      setItems((cur) => upsert(cur, next));
      if (created) setTotal((n) => n + 1);
    } else if (items.some((s) => s.id === next.id)) {
      setItems((cur) => cur.filter((s) => s.id !== next.id));
      setTotal((n) => Math.max(0, n - 1));
    }
  };

  const load = (status: ScheduledSendStatus | null, offset: number) =>
    startLoad(async () => {
      try {
        const res = await listScheduledSendsAction(botId, status, pageSize, offset);
        if (!res.ok) return void toast.error(res.error);
        setItems((cur) => (offset === 0 ? res.data.scheduled_sends : [...cur, ...res.data.scheduled_sends]));
        setTotal(res.data.total);
      } catch {
        toast.error(tErr("actionFailed"));
      }
    });

  // Poll sends whose latest run still works, so its status and counts move on their own.
  const activeKey = items
    .filter((s) => s.last_run && isRunActive(s.last_run.status))
    .map((s) => s.id)
    .join(",");
  useEffect(() => {
    if (!activeKey) return;
    const ids = activeKey.split(",");
    const id = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const results = await Promise.all(ids.map((sid) => getScheduledSendAction(botId, sid)));
        for (const r of results) if (r.ok) place(r.send);
      } catch {
        // A missed tick is retried on the next one.
      }
    }, POLL_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `place` only reads `filter`
  }, [botId, activeKey, filter]);

  const control = async (s: ScheduledSend, action: ScheduledSendControl): Promise<boolean> => {
    setBusyId(s.id);
    try {
      const res = await controlScheduledSendAction(botId, s.id, action);
      if (!res.ok) {
        toast.error(res.error);
        return false;
      }
      place(res.send);
      toast.success(t(CONTROL_TOAST[action]));
      return true;
    } catch {
      toast.error(tErr("actionFailed"));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const runNow = async (s: ScheduledSend) => {
    setBusyId(s.id);
    try {
      const res = await runScheduledSendAction(botId, s.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(t("runQueuedToast"));
      setConfirmRun(null);
      const fresh = await getScheduledSendAction(botId, s.id);
      if (fresh.ok) place(fresh.send);
    } catch {
      toast.error(tErr("actionFailed"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      <RecapCard recap={weeklyRecap} />

      <div className="card mt-5 overflow-hidden">
        <div className="hairline-b flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="mr-2 text-[13.5px] font-semibold tracking-tight">{t("title")}</h3>
            {FILTERS.map((s) => (
              <button
                key={s ?? "all"}
                type="button"
                aria-pressed={filter === s}
                disabled={loading}
                onClick={() => {
                  setFilter(s);
                  load(s, 0);
                }}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-[12px] transition-colors",
                  filter === s
                    ? "border-[rgba(91,140,255,0.30)] bg-[rgba(91,140,255,0.12)] text-[#a8c0ff]"
                    : "border-[var(--line)] text-[var(--fg-2)] hover:text-[var(--fg-0)]",
                )}
              >
                {s ? t(`status.${s}`) : t("filterAll")}
              </button>
            ))}
            {loading && <Icon name="loader" size={14} className="spin ml-1 text-[var(--fg-3)]" />}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="xs" icon="refresh" onClick={() => load(filter, 0)} loading={loading}>
              {common("refresh")}
            </Button>
            <Button variant="primary" size="sm" icon="plus" onClick={() => setEditing({ send: null })}>
              {t("new")}
            </Button>
          </div>
        </div>

        {items.length === 0 ? (
          <EmptyState icon="clock" title={t("emptyTitle")} hint={t("emptyHint")} />
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {items.map((s) => (
              <SendRow
                key={s.id}
                s={s}
                zone={pickTimeZone(s.timezone, timeZone)}
                busy={busyId === s.id}
                onEdit={() => setEditing({ send: s })}
                onPreview={() =>
                  setPreviewing({ form: formFromSend(s), base: formFromSend(s), id: s.id, timeZone: pickTimeZone(s.timezone, timeZone) })
                }
                onRun={() => setConfirmRun(s)}
                onPause={() => void control(s, "pause")}
                onResume={() => void control(s, "resume")}
                onCancel={() => setConfirmCancel(s)}
                onHistory={() => setRunsOf(s)}
              />
            ))}
          </div>
        )}

        {items.length < total && (
          <div className="hairline-t flex justify-center px-4 py-3">
            <Button variant="ghost" size="sm" onClick={() => load(filter, items.length)} loading={loading}>
              {t("loadMore")}
            </Button>
          </div>
        )}
      </div>

      {editing && (
        <SendEditor
          botId={botId}
          send={editing.send}
          timeZone={pickTimeZone(editing.send?.timezone, timeZone)}
          botTimeZone={timeZone}
          regions={regions}
          regionFilter={regionFilter}
          platforms={platforms}
          onClose={() => setEditing(null)}
          onPreview={(form) => {
            const base = editing.send ? formFromSend(editing.send) : undefined;
            // A changed schedule is compiled in the bot's current zone, like the save would.
            const moved = !base || changedFields(inputFromForm(base), inputFromForm(form)).includes("schedule");
            setPreviewing({
              form,
              base,
              id: editing.send?.id,
              timeZone: moved ? timeZone : pickTimeZone(editing.send?.timezone, timeZone),
            });
          }}
          onSaved={(send, created) => {
            place(send, created);
            setEditing(null);
            toast.success(created ? t("createdToast", { number: send.number }) : t("updatedToast"));
          }}
        />
      )}

      {previewing && (
        <SendPreview
          botId={botId}
          form={previewing.form}
          base={previewing.base}
          scheduledSendId={previewing.id}
          regionFilter={regionFilter}
          timeZone={previewing.timeZone}
          onClose={() => setPreviewing(null)}
        />
      )}

      {runsOf && (
        <RunsModal botId={botId} send={runsOf} timeZone={pickTimeZone(runsOf.timezone, timeZone)} onClose={() => setRunsOf(null)} />
      )}

      <Modal
        open={!!confirmRun}
        onClose={() => setConfirmRun(null)}
        title={t("runNowTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmRun(null)}>
              {common("cancel")}
            </Button>
            <Button
              variant="primary"
              icon="send"
              loading={!!confirmRun && busyId === confirmRun.id}
              onClick={() => confirmRun && void runNow(confirmRun)}
            >
              {t("runNow")}
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[var(--fg-1)]">
          {t("runNowConfirm", { number: confirmRun?.number ?? 0, name: confirmRun?.name ?? "" })}
        </p>
      </Modal>

      <Modal
        open={!!confirmCancel}
        onClose={() => setConfirmCancel(null)}
        title={t("cancelTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmCancel(null)}>
              {t("keep")}
            </Button>
            <Button
              variant="danger"
              icon="x"
              loading={!!confirmCancel && busyId === confirmCancel.id}
              onClick={async () => {
                if (confirmCancel && (await control(confirmCancel, "cancel"))) setConfirmCancel(null);
              }}
            >
              {t("cancelSend")}
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[var(--fg-1)]">{t("cancelConfirm")}</p>
      </Modal>
    </div>
  );
}

function SendRow({
  s,
  zone,
  busy,
  onEdit,
  onPreview,
  onRun,
  onPause,
  onResume,
  onCancel,
  onHistory,
}: {
  s: ScheduledSend;
  /** The send's zone, checked (an unknown zone would make Intl throw). */
  zone: string;
  busy: boolean;
  onEdit: () => void;
  onPreview: () => void;
  onRun: () => void;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onHistory: () => void;
}) {
  const t = useTranslations("ScheduledSends");
  const f = useFormatter();
  const fmt = (iso: string) =>
    f.dateTime(parseBotDate(iso), { dateStyle: "medium", timeStyle: "short", timeZone: zone });
  const editable = s.status === "active" || s.status === "paused";
  const run = s.last_run;

  return (
    <div className="px-4 py-4 md:px-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] text-[var(--fg-3)]">#{s.number}</span>
            <span className="text-[13.5px] font-semibold tracking-tight">{s.name}</span>
            <Badge tone={STATUS_TONE[s.status]}>{t(`status.${s.status}`)}</Badge>
            <Badge tone={s.content_type === "prompt" ? "accent" : "neutral"}>{t(`contentType.${s.content_type}`)}</Badge>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-[var(--fg-2)]">
            <span>{s.schedule_description}</span>
            <span>· {t(`audience.${s.audience}`)}</span>
            {s.regions && s.regions.length > 0 && <span>· {s.regions.join(", ")}</span>}
          </div>
          <p className="mt-1.5 line-clamp-2 whitespace-pre-wrap break-words text-[12.5px] leading-snug text-[var(--fg-1)]">
            {s.content}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-[var(--fg-3)]">
            {s.next_run_at && <span>{t("nextRun", { date: fmt(s.next_run_at), zone })}</span>}
            {run && (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {t("lastRun")} <Badge tone={RUN_TONE[run.status]}>{t(`runStatus.${run.status}`)}</Badge>
                {fmt(run.scheduled_for)} ·{" "}
                {t("runCounts", { sent: run.counts.sent, total: run.counts.total, failed: run.counts.failed, skipped: run.counts.skipped })}
                {run.error && <RunError code={run.error} />}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="xs" icon="history" onClick={onHistory}>
            {t("history")}
          </Button>
          <Button variant="ghost" size="xs" icon="eye" onClick={onPreview}>
            {t("preview")}
          </Button>
          {editable && (
            <Button variant="ghost" size="xs" icon="edit" onClick={onEdit}>
              {t("edit")}
            </Button>
          )}
          {s.status !== "cancelled" && (
            <Button variant="secondary" size="xs" icon="send" onClick={onRun} disabled={busy}>
              {t("runNow")}
            </Button>
          )}
          {s.status === "active" && (
            <Button variant="secondary" size="xs" icon="clock" onClick={onPause} loading={busy}>
              {t("pause")}
            </Button>
          )}
          {s.status === "paused" && (
            <Button variant="secondary" size="xs" icon="send" onClick={onResume} loading={busy}>
              {t("resume")}
            </Button>
          )}
          {editable && (
            <Button variant="ghost" size="xs" icon="x" onClick={onCancel} disabled={busy}>
              {t("cancel")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The weekly recap, read-only: it is still managed by its weekly_recap_* settings. */
function RecapCard({ recap }: { recap: WeeklyRecapSummary }) {
  const t = useTranslations("ScheduledSends");
  const f = useFormatter();
  const [open, setOpen] = useState(false);
  // The recap counts weekdays from Monday (0 = Monday); weekdayDate counts from Sunday.
  const day = f.dateTime(weekdayDate((recap.weekday + 1) % 7), { weekday: "long", timeZone: "UTC" });
  const time = `${String(recap.hour).padStart(2, "0")}:${String(recap.minute).padStart(2, "0")}`;

  return (
    <div className="card p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-[14px] font-semibold tracking-tight">{t("recapTitle")}</h3>
            <Badge tone={recap.enabled ? "ok" : "neutral"}>{recap.enabled ? t("recapOn") : t("recapOff")}</Badge>
            <Badge>{t("readOnly")}</Badge>
          </div>
          <p className="mt-1 text-[12.5px] text-[var(--fg-2)]">
            {t("recapWhen", { day, time, zone: recap.timezone })} ·{" "}
            {t("recapReach", { groups: recap.groups, subscribers: recap.subscribers })}
          </p>
          <p className="mt-0.5 text-[11.5px] text-[var(--fg-3)]">{t("recapManaged")}</p>
        </div>
        <Button variant="ghost" size="xs" icon={open ? "chevronDown" : "chevronRight"} onClick={() => setOpen((o) => !o)}>
          {t("recapPrompt")}
        </Button>
      </div>
      {open && (
        <pre className="scroll mt-3 max-h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-md bg-[#0b0e14] px-3 py-2 font-mono text-[12px] leading-[1.6] text-[#d6dbe6]">
          {recap.default_prompt}
        </pre>
      )}
    </div>
  );
}
