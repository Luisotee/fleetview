import type { ReactNode } from "react";

import { Icon } from "@/components/icon";

/** Centered brand card shell shared by the sign-in and invite-accept screens. */
export function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className="card w-full max-w-[400px] overflow-hidden">
      <div className="flex flex-col items-center gap-3 px-6 pb-5 pt-7 text-center">
        <div
          className="flex h-10 w-10 items-center justify-center rounded-xl"
          style={{
            background: "linear-gradient(140deg, #5b8cff, #2a4ba8)",
            boxShadow: "inset 0 1px 0 rgba(255,255,255,0.2)",
          }}
        >
          <Icon name="logo" size={20} className="text-white" />
        </div>
        <div>
          <h1 className="text-[16px] font-semibold tracking-tight text-[var(--fg-0)]">{title}</h1>
          <p className="mt-1 text-[12.5px] text-[var(--fg-3)]">{subtitle}</p>
        </div>
      </div>
      <div className="px-6 pb-6">{children}</div>
    </div>
  );
}

/** Labelled form field matching the bot form's field styling. */
export function AuthField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <div className="text-[12px] font-semibold">{label}</div>
        {hint && <div className="text-[11px] text-[var(--fg-3)]">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

/** Inline error banner (mirrors the bot form's error style). */
export function AuthError({ message }: { message: string }) {
  return (
    <div
      className="flex items-start gap-2 rounded-md p-2.5 text-[12px]"
      style={{
        background: "rgba(239,107,107,0.08)",
        border: "1px solid rgba(239,107,107,0.25)",
        color: "#fca5a5",
      }}
    >
      <Icon name="alertCircle" size={14} className="mt-0.5 shrink-0" />
      {message}
    </div>
  );
}
