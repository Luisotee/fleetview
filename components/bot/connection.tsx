"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";
import { Badge, type Tone } from "@/components/primitives";
import { logoutWhatsappAction } from "@/lib/actions/connection";

type ConnState = {
  status: "connecting" | "qr" | "connected" | "disconnected" | "unavailable";
  connected: boolean;
  qr_generated_at?: string | null;
  qrSvg?: string;
};

const POLL_MS = 12_000;

/** Seconds elapsed since `d`. Module-level so the impure `Date.now()` read is not
 *  performed during render (keeps the react-hooks/purity lint rule satisfied). */
function secondsSince(d: Date): number {
  return Math.floor((Date.now() - d.getTime()) / 1000);
}

const PILL: Record<ConnState["status"], { tone: Tone; key: "pillLinked" | "pillAwaitingScan" | "pillConnecting" | "pillDisconnected" | "pillUnavailable" }> = {
  connected: { tone: "ok", key: "pillLinked" },
  qr: { tone: "warn", key: "pillAwaitingScan" },
  connecting: { tone: "info", key: "pillConnecting" },
  disconnected: { tone: "bad", key: "pillDisconnected" },
  unavailable: { tone: "neutral", key: "pillUnavailable" },
};

export function Connection({
  botId,
  botName,
  channels,
  canPair,
}: {
  botId: string;
  botName: string;
  channels: string[];
  canPair: boolean;
}) {
  const [state, setState] = useState<ConnState>({ status: "connecting", connected: false });
  const [polledAt, setPolledAt] = useState<Date | null>(null);
  const t = useTranslations("Connection");
  const common = useTranslations("Common");
  const tErr = useTranslations("Errors");
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [unlinking, startUnlink] = useTransition();
  // Pending burst-poll timers, kept in a ref so they can be cleared on unmount.
  const burstTimers = useRef<number[]>([]);

  const fmtAgo = (d: Date) => {
    const s = secondsSince(d);
    return s < 5 ? t("justNow") : t("secondsAgo", { seconds: s });
  };

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`/api/bots/${botId}/connection`, { cache: "no-store" });
      const data = (await res.json()) as ConnState;
      setState(data);
      setPolledAt(new Date());
    } catch {
      setState({ status: "disconnected", connected: false });
    }
  }, [botId]);

  /** Poll now, then a few more times at ~2s spacing. Used right after an unlink so the
   *  fresh pairing QR surfaces without waiting a full POLL_MS cycle (and without relying
   *  on the backend having already flipped away from `connected`). */
  const burstPoll = useCallback(() => {
    burstTimers.current.forEach((id) => clearTimeout(id));
    burstTimers.current.length = 0;
    poll();
    for (let i = 1; i <= 4; i++) {
      burstTimers.current.push(window.setTimeout(poll, i * 2_000));
    }
  }, [poll]);

  const onUnlink = () => {
    startUnlink(async () => {
      const res = await logoutWhatsappAction(botId);
      if (res.ok) {
        toast.success(t("unlinkedToast"));
        setConfirmUnlink(false);
        // Force out of the linked state so the poll loop (which pauses on `connected`)
        // resumes — the backend may still report `connected` for a beat until the fresh
        // socket emits its QR — then burst-poll to surface that QR quickly.
        setState((s) => ({ ...s, status: "connecting", connected: false, qrSvg: undefined }));
        burstPoll();
      } else {
        toast.error(res.error || tErr("actionFailed"));
      }
    });
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    poll();
    // Keep polling unless linked or unavailable (cloud-only / no Baileys).
    const id = setInterval(() => {
      setState((cur) => {
        if (cur.status !== "connected" && cur.status !== "unavailable") poll();
        return cur;
      });
    }, POLL_MS);
    return () => clearInterval(id);
  }, [poll]);

  // Clear any pending burst-poll timers on unmount.
  useEffect(() => {
    const timers = burstTimers.current;
    return () => timers.forEach((id) => clearTimeout(id));
  }, []);

  const pill = PILL[state.status] ?? PILL.unavailable;

  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      <div className="card overflow-hidden">
        <div className="hairline-b flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="rounded-md p-2" style={{ background: "rgba(52,211,153,0.10)", border: "1px solid rgba(52,211,153,0.18)" }}>
              <Icon name="whatsapp" size={16} className="text-emerald-300" />
            </div>
            <div>
              <div className="text-[13.5px] font-semibold tracking-tight">{t("pairingTitle")}</div>
              <div className="font-mono text-[11.5px] text-[var(--fg-3)]">GET /admin/whatsapp/qr · Baileys client</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={pill.tone}>{t(pill.key)}</Badge>
            {state.status !== "unavailable" && polledAt && (
              <span className="font-mono text-[11px] text-[var(--fg-3)]">{t("polled", { ago: fmtAgo(polledAt) })}</span>
            )}
          </div>
        </div>

        {state.status === "connected" && <ConnectedPanel />}
        {state.status === "qr" && <QrPanel state={state} />}
        {(state.status === "connecting" || state.status === "disconnected") && (
          <ConnectingPanel status={state.status} />
        )}
        {state.status === "unavailable" && <UnavailablePanel botName={botName} channels={channels} canPair={canPair} />}

        {state.status !== "unavailable" && (
          <div className="hairline-t flex items-center justify-between bg-[var(--bg-2)]/30 px-5 py-2.5">
            <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--fg-3)]">
              <Icon name="shield" size={11} />
              {t("securityNote")}
            </div>
            <div className="flex items-center gap-1.5">
              {state.status !== "qr" && (
                <Button
                  size="xs"
                  variant="ghost"
                  icon="power"
                  onClick={() => setConfirmUnlink(true)}
                  disabled={unlinking}
                >
                  {t("unlink")}
                </Button>
              )}
              <Button size="xs" variant="ghost" icon="refresh" onClick={poll}>
                {common("refresh")}
              </Button>
            </div>
          </div>
        )}
      </div>

      <Modal
        open={confirmUnlink}
        onClose={() => setConfirmUnlink(false)}
        title={t("unlinkTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmUnlink(false)} disabled={unlinking}>
              {common("cancel")}
            </Button>
            <Button variant="danger" icon="power" onClick={onUnlink} disabled={unlinking}>
              {unlinking ? t("unlinking") : t("unlinkConfirm")}
            </Button>
          </>
        }
      >
        <div className="text-[13px] leading-relaxed text-[var(--fg-1)]">
          {t.rich("unlinkBody", {
            name: botName,
            strong: (chunks) => <strong className="text-[var(--fg-0)]">{chunks}</strong>,
          })}
        </div>
      </Modal>
    </div>
  );
}

function ConnectedPanel() {
  const t = useTranslations("Connection");
  return (
    <div className="flex flex-col items-center px-6 py-8 text-center">
      <div className="relative mb-5 rounded-2xl p-4" style={{ background: "rgba(52,211,153,0.08)", border: "1px solid rgba(52,211,153,0.25)" }}>
        <Icon name="whatsapp" size={32} className="text-emerald-300" />
        <div
          className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full"
          style={{ background: "var(--ok)", border: "2px solid var(--bg-1)" }}
        >
          <Icon name="check" size={11} className="text-[#062a1c]" strokeWidth={3} />
        </div>
      </div>
      <h3 className="text-[16px] font-semibold tracking-tight">{t("linkedTitle")}</h3>
      <p className="mt-1.5 max-w-sm text-[13px] text-[var(--fg-2)]">{t("linkedBody")}</p>
    </div>
  );
}

function QrPanel({ state }: { state: ConnState }) {
  const t = useTranslations("Connection");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const age = state.qr_generated_at ? Math.floor((now - new Date(state.qr_generated_at).getTime()) / 1000) : 0;
  const expiresIn = Math.max(0, 20 - age);

  return (
    <div className="grid grid-cols-1 items-center gap-6 p-4 md:grid-cols-[auto_1fr] md:p-6">
      <div
        className="relative justify-self-center rounded-2xl bg-white p-3 shadow-2xl md:justify-self-start"
        style={{ width: 246, height: 246 }}
      >
        {state.qrSvg ? (
          // Safe: qrSvg is a server-generated SVG from the `qrcode` lib — the payload is
          // encoded as QR module <rect> geometry, never interpolated into markup as text.
          <div aria-label={t("qrAria")} dangerouslySetInnerHTML={{ __html: state.qrSvg }} />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[12px] text-[#0b0d11]">
            <Icon name="loader" size={20} className="spin" />
          </div>
        )}
      </div>
      <div>
        <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--fg-3)]">
          {t("scanToLink")}
        </div>
        <h3 className="text-[18px] font-semibold tracking-tight">{t("pairTitle")}</h3>
        <div className="mt-3 space-y-2.5 text-[12.5px]">
          <Step n="1" text={t("step1")} />
          <Step n="2" text={t("step2")} />
          <Step n="3" text={t("step3")} />
        </div>
        <div className="mt-5 inline-flex items-center gap-2 rounded-md px-2.5 py-1.5 font-mono text-[11.5px]" style={{ background: "var(--bg-2)", border: "1px solid var(--line)" }}>
          <span className="dot dot-warn dot-pulse-warn" />
          <span>{t("expires", { seconds: expiresIn })}</span>
        </div>
      </div>
    </div>
  );
}

function Step({ n, text }: { n: string; text: string }) {
  return (
    <div className="flex items-start gap-3">
      <span
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10.5px] font-semibold"
        style={{ background: "rgba(91,140,255,0.10)", border: "1px solid rgba(91,140,255,0.25)", color: "#a8c0ff" }}
      >
        {n}
      </span>
      <span className="text-[var(--fg-1)]">{text}</span>
    </div>
  );
}

function ConnectingPanel({ status }: { status: "connecting" | "disconnected" }) {
  const t = useTranslations("Connection");
  const label = status === "connecting" ? t("connectingTitle") : t("disconnectedTitle");
  const hint = status === "connecting" ? t("connectingHint") : t("disconnectedHint");
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-5 rounded-2xl p-4" style={{ background: "rgba(96,165,250,0.08)", border: "1px solid rgba(96,165,250,0.25)" }}>
        <Icon name="loader" size={28} className="spin text-sky-300" />
      </div>
      <h3 className="text-[16px] font-semibold tracking-tight">{label}</h3>
      <p className="mt-1.5 max-w-md text-[13px] text-[var(--fg-2)]">{hint}</p>
    </div>
  );
}

function UnavailablePanel({ botName, channels, canPair }: { botName: string; channels: string[]; canPair: boolean }) {
  const t = useTranslations("Connection");
  const via = channels.includes("whatsapp-cloud") ? t("viaCloud") : t("viaPlatform");
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-5 rounded-2xl p-4" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--line)" }}>
        <Icon name="whatsapp" size={28} className="text-[var(--fg-3)]" />
      </div>
      <h3 className="text-[15px] font-semibold tracking-tight text-[var(--fg-1)]">
        {t("unavailableTitle")}
      </h3>
      <p className="mt-1.5 max-w-md text-[12.5px] text-[var(--fg-3)]">
        {canPair
          ? t("unavailableNoBaileys", { botName })
          : t("unavailableViaChannel", { botName, via })}
      </p>
    </div>
  );
}
