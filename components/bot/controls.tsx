"use client";

import { Icon } from "@/components/icon";
import { cn } from "@/lib/utils";

export function Segmented<T extends string>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; disabled?: boolean }[];
  value: T;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 text-[12px] font-semibold">{label}</div>
      <div className="inline-flex rounded-md border border-[var(--line)] p-0.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            disabled={disabled || o.disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              "rounded px-3 py-1 text-[12.5px] transition-colors disabled:cursor-not-allowed disabled:opacity-40",
              value === o.value
                ? "bg-[rgba(91,140,255,0.14)] text-[#a8c0ff]"
                : "text-[var(--fg-2)] hover:text-[var(--fg-0)]",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const NOTICE_STYLE = {
  bad: { background: "rgba(239,107,107,0.08)", border: "1px solid rgba(239,107,107,0.25)", color: "#fca5a5" },
  warn: { background: "rgba(245,180,84,0.08)", border: "1px solid rgba(245,180,84,0.25)", color: "#fcd34d" },
  info: { background: "rgba(91,140,255,0.08)", border: "1px solid rgba(91,140,255,0.25)", color: "var(--fg-1)" },
} as const;

/** A one-line banner (the broadcasts tab's notice style). */
export function Notice({
  tone,
  icon,
  children,
  action,
}: {
  tone: keyof typeof NOTICE_STYLE;
  icon: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-[12px] leading-snug"
      style={NOTICE_STYLE[tone]}
    >
      <span className="flex items-start gap-2">
        <Icon name={icon} size={14} className="mt-px shrink-0" />
        <span>{children}</span>
      </span>
      {action}
    </div>
  );
}
