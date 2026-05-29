import type { ReactNode } from "react";

import { Icon } from "@/components/icon";
import { cn } from "@/lib/utils";

/** Point-in-time fleet/bot status. Ported from the design's STATUS_META. */
export type Status = "healthy" | "degraded" | "down" | "processing";

export const STATUS_META: Record<
  Status,
  { label: string; color: string; dot: string; glow: string; text: string; bg: string }
> = {
  healthy: {
    label: "Healthy",
    color: "var(--ok)",
    dot: "dot-ok",
    glow: "glow-ok",
    text: "text-emerald-300",
    bg: "rgba(52,211,153,0.10)",
  },
  degraded: {
    label: "Degraded",
    color: "var(--warn)",
    dot: "dot-warn dot-pulse-warn",
    glow: "glow-warn",
    text: "text-amber-300",
    bg: "rgba(245,180,84,0.10)",
  },
  down: {
    label: "Down",
    color: "var(--bad)",
    dot: "dot-bad dot-pulse-bad",
    glow: "glow-bad",
    text: "text-rose-300",
    bg: "rgba(239,107,107,0.10)",
  },
  processing: {
    label: "Processing",
    color: "var(--info)",
    dot: "dot-info",
    glow: "",
    text: "text-sky-300",
    bg: "rgba(96,165,250,0.10)",
  },
};

export function StatusDot({ status, size = 8 }: { status: Status; size?: number }) {
  const m = STATUS_META[status] ?? STATUS_META.healthy;
  return <span className={`dot ${m.dot}`} style={{ width: size, height: size }} />;
}

export function StatusBadge({
  status,
  label,
  compact = false,
}: {
  status: Status;
  label?: string;
  compact?: boolean;
}) {
  const m = STATUS_META[status] ?? STATUS_META.healthy;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full text-[11.5px] font-medium uppercase tracking-wider ${m.text}`}
      style={{ background: m.bg, padding: compact ? "2px 8px" : "3px 10px", letterSpacing: "0.06em" }}
    >
      <span className={`dot ${m.dot}`} style={{ width: 6, height: 6 }} />
      {label ?? m.label}
    </span>
  );
}

export function ChannelPill({ channel }: { channel: string }) {
  const map: Record<string, { icon: string; label: string }> = {
    whatsapp: { icon: "whatsapp", label: "WhatsApp" },
    "whatsapp-cloud": { icon: "whatsapp", label: "WhatsApp Cloud" },
    telegram: { icon: "telegram", label: "Telegram" },
  };
  const m = map[channel] ?? { icon: "globe", label: channel };
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11.5px]"
      style={{ background: "rgba(255,255,255,0.04)", border: "1px solid var(--line)", color: "var(--fg-1)" }}
    >
      <Icon name={m.icon} size={12} />
      {m.label}
    </span>
  );
}

export type Tone = "neutral" | "ok" | "warn" | "bad" | "info" | "accent";

const BADGE_TONES: Record<Tone, { bg: string; color: string; border: string }> = {
  neutral: { bg: "rgba(255,255,255,0.04)", color: "var(--fg-1)", border: "var(--line)" },
  ok: { bg: "rgba(52,211,153,0.10)", color: "#86efac", border: "rgba(52,211,153,0.25)" },
  warn: { bg: "rgba(245,180,84,0.10)", color: "#fcd34d", border: "rgba(245,180,84,0.25)" },
  bad: { bg: "rgba(239,107,107,0.10)", color: "#fca5a5", border: "rgba(239,107,107,0.28)" },
  info: { bg: "rgba(96,165,250,0.10)", color: "#93c5fd", border: "rgba(96,165,250,0.25)" },
  accent: { bg: "rgba(91,140,255,0.12)", color: "#a8c0ff", border: "rgba(91,140,255,0.28)" },
};

export function Badge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  const t = BADGE_TONES[tone] ?? BADGE_TONES.neutral;
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11.5px] font-medium", className)}
      style={{ background: t.bg, color: t.color, border: `1px solid ${t.border}` }}
    >
      {children}
    </span>
  );
}

export function Card({
  children,
  className = "",
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div className={cn("card", className)} style={style}>
      {children}
    </div>
  );
}

export function SectionTitle({
  children,
  eyebrow,
  right,
  className = "",
}: {
  children: ReactNode;
  eyebrow?: string;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end justify-between mb-3", className)}>
      <div>
        {eyebrow && (
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--fg-3)] mb-1">
            {eyebrow}
          </div>
        )}
        <h2 className="text-[15px] font-semibold tracking-tight text-[var(--fg-0)]">{children}</h2>
      </div>
      {right}
    </div>
  );
}

export function KPI({
  label,
  value,
  icon,
  sublabel,
}: {
  label: string;
  value: ReactNode;
  icon?: string;
  sublabel?: ReactNode;
}) {
  return (
    <div className="card px-4 py-3">
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">{label}</div>
        {icon && <Icon name={icon} size={13} className="text-[var(--fg-3)]" />}
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <div className="text-[22px] font-semibold tracking-tight text-[var(--fg-0)] font-mono tabular-nums">
          {value}
        </div>
      </div>
      {sublabel && <div className="mt-0.5 text-[11.5px] text-[var(--fg-3)]">{sublabel}</div>}
    </div>
  );
}

/** Denser stat tile than {@link KPI} — used in the mobile 3-up stat strips. */
export function MiniStat({
  label,
  value,
  sub,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="card px-3 py-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-3)]">{label}</div>
      <div className="mt-0.5 font-mono text-[18px] font-semibold tabular-nums tracking-tight">{value}</div>
      {sub && <div className="mt-0.5 truncate text-[10px] text-[var(--fg-3)]">{sub}</div>}
    </div>
  );
}

export function BotAvatar({
  name,
  color = "#5b8cff",
  size = 36,
  ring = false,
}: {
  name: string;
  color?: string;
  size?: number;
  ring?: boolean;
}) {
  const letter = name?.[0]?.toUpperCase() ?? "?";
  return (
    <div
      className="relative rounded-xl overflow-hidden flex items-center justify-center font-semibold shrink-0"
      style={{
        width: size,
        height: size,
        background: `linear-gradient(140deg, ${color}, color-mix(in oklab, ${color} 35%, black))`,
        boxShadow: ring
          ? `0 0 0 2px var(--bg-1), 0 0 0 3px ${color}55`
          : "inset 0 1px 0 rgba(255,255,255,0.15)",
        color: "#0b0d11",
        fontSize: size * 0.42,
      }}
    >
      {letter}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon?: string;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6">
      <div
        className="rounded-xl p-3 mb-3"
        style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--line)" }}
      >
        <Icon name={icon ?? "sparkle"} size={20} className="text-[var(--fg-2)]" />
      </div>
      <div className="text-[14px] font-semibold text-[var(--fg-0)]">{title}</div>
      {hint && <div className="text-[12.5px] text-[var(--fg-2)] mt-1 max-w-xs">{hint}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Inline Postgres/Redis dependency chip (fleet cards, dense rows). */
export function DepInline({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px]">
      <span className={`dot ${ok ? "dot-ok" : "dot-bad dot-pulse-bad"}`} style={{ width: 6, height: 6 }} />
      <span className="text-[var(--fg-2)]">{label}</span>
      <span className="font-mono text-[var(--fg-3)]">{ok ? "OK" : "FAIL"}</span>
    </span>
  );
}
