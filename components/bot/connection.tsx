"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Badge, type Tone } from "@/components/primitives";

type ConnState = {
  status: "connecting" | "qr" | "connected" | "disconnected" | "unavailable";
  connected: boolean;
  qr_generated_at?: string | null;
  qrSvg?: string;
};

const POLL_MS = 12_000;

const PILL: Record<ConnState["status"], { tone: Tone; label: string }> = {
  connected: { tone: "ok", label: "Linked" },
  qr: { tone: "warn", label: "Awaiting scan" },
  connecting: { tone: "info", label: "Connecting" },
  disconnected: { tone: "bad", label: "Disconnected" },
  unavailable: { tone: "neutral", label: "Unavailable" },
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
              <div className="text-[13.5px] font-semibold tracking-tight">WhatsApp pairing</div>
              <div className="font-mono text-[11.5px] text-[var(--fg-3)]">GET /admin/whatsapp/qr · Baileys client</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={pill.tone}>{pill.label}</Badge>
            {state.status !== "unavailable" && polledAt && (
              <span className="font-mono text-[11px] text-[var(--fg-3)]">polled {fmtAgo(polledAt)}</span>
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
              QR payload is sensitive — rendered server-side, never stored or copyable.
            </div>
            <Button size="xs" variant="ghost" icon="refresh" onClick={poll}>
              Refresh
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function ConnectedPanel() {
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
      <h3 className="text-[16px] font-semibold tracking-tight">Linked to WhatsApp</h3>
      <p className="mt-1.5 max-w-sm text-[13px] text-[var(--fg-2)]">
        The Baileys client is paired and receiving messages. The bot&apos;s number stays online as long
        as this device is reachable.
      </p>
    </div>
  );
}

function QrPanel({ state }: { state: ConnState }) {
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
          <div aria-label="WhatsApp pairing QR code" dangerouslySetInnerHTML={{ __html: state.qrSvg }} />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[12px] text-[#0b0d11]">
            <Icon name="loader" size={20} className="spin" />
          </div>
        )}
      </div>
      <div>
        <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--fg-3)]">
          Scan to link
        </div>
        <h3 className="text-[18px] font-semibold tracking-tight">Pair with WhatsApp</h3>
        <div className="mt-3 space-y-2.5 text-[12.5px]">
          <Step n="1" text="Open WhatsApp on the device that owns the bot's number." />
          <Step n="2" text="Go to Settings → Linked devices → Link a device." />
          <Step n="3" text="Scan this QR code. The page refreshes automatically." />
        </div>
        <div className="mt-5 inline-flex items-center gap-2 rounded-md px-2.5 py-1.5 font-mono text-[11.5px]" style={{ background: "var(--bg-2)", border: "1px solid var(--line)" }}>
          <span className="dot dot-warn dot-pulse-warn" />
          <span>Code expires in {expiresIn}s · auto-refreshes</span>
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
  const label = status === "connecting" ? "Connecting to WhatsApp…" : "Disconnected — reconnecting…";
  const hint =
    status === "connecting"
      ? "The client is establishing a session. A QR code will appear here if pairing is required."
      : "The session was lost (a network hiccup or the linked device went offline). Reconnecting now.";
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
  const via = channels.includes("whatsapp-cloud") ? "WhatsApp Cloud API" : "messaging platform";
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-5 rounded-2xl p-4" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--line)" }}>
        <Icon name="whatsapp" size={28} className="text-[var(--fg-3)]" />
      </div>
      <h3 className="text-[15px] font-semibold tracking-tight text-[var(--fg-1)]">
        No Baileys WhatsApp client
      </h3>
      <p className="mt-1.5 max-w-md text-[12.5px] text-[var(--fg-3)]">
        {canPair
          ? `${botName} reports no Baileys client right now (Cloud-only or not deployed). Device pairing isn't available.`
          : `${botName} delivers through the ${via}, which doesn't require device pairing. Configure channel credentials via the deployment's environment.`}
      </p>
    </div>
  );
}

function fmtAgo(d: Date): string {
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 5) return "just now";
  return `${s}s ago`;
}
