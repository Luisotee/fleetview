import type { ReactNode } from "react";

import { Skeleton, SkeletonKpiRow } from "@/components/skeleton";

/**
 * Overview-tab content skeleton. Shared by `app/bots/[botId]/loading.tsx` and the
 * bots-segment boundary `app/bots/loading.tsx` so the content region is identical
 * across the swap (shell skeleton → real chrome + this) — no reflow.
 */
export function OverviewSkeleton() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      {/* Phones: identity hero */}
      <div className="mb-5 flex items-start gap-3 md:hidden">
        <Skeleton width={56} height={56} rounded="xl" />
        <div className="flex-1 space-y-2">
          <Skeleton width={160} height={20} />
          <Skeleton width="80%" height={12} />
          <Skeleton width={120} height={20} rounded="md" />
        </div>
      </div>

      {/* Phones: 3-up ministats */}
      <div className="mb-4 grid grid-cols-3 gap-2 md:hidden">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="card space-y-1.5 px-3 py-2.5">
            <Skeleton width="60%" height={9} />
            <Skeleton width="50%" height={18} />
          </div>
        ))}
      </div>

      {/* Desktop: KPI cards */}
      <SkeletonKpiRow count={3} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Health */}
        <div className="card overflow-hidden lg:col-span-2">
          <div className="hairline-b flex items-center justify-between px-5 py-4">
            <div className="space-y-2">
              <Skeleton width={48} height={10} />
              <Skeleton width={140} height={15} />
            </div>
            <Skeleton width={120} height={22} rounded="md" />
          </div>
          {Array.from({ length: 2 }, (_, i) => (
            <div
              key={i}
              className="hairline-b flex items-center justify-between px-5 py-4 last:border-b-0"
            >
              <div className="flex items-center gap-3">
                <Skeleton width={32} height={32} rounded="md" />
                <div className="space-y-1.5">
                  <Skeleton width={90} height={13} />
                  <Skeleton width={190} height={11} />
                </div>
              </div>
              <Skeleton width={56} height={14} />
            </div>
          ))}
          <div className="hairline-t px-5 py-3">
            <Skeleton width={220} height={11} />
          </div>
        </div>

        {/* Connection */}
        <div className="card p-5">
          <Skeleton width={90} height={10} className="mb-3" />
          {Array.from({ length: 4 }, (_, i) => (
            <div
              key={i}
              className="hairline-b flex items-center justify-between py-2.5 last:border-b-0"
            >
              <Skeleton width={70} height={12} />
              <Skeleton width={120} height={12} />
            </div>
          ))}
          <div className="hairline-t mt-3 flex gap-2 pt-3">
            <Skeleton width={90} height={26} rounded="md" />
            <Skeleton width={70} height={26} rounded="md" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Full bot-detail chrome placeholder mirroring `app/bots/[botId]/layout.tsx`
 * (mobile app bar + desktop header + tab rail + mobile bottom nav), with a content
 * slot. Rendered by `app/bots/loading.tsx` — the boundary that catches the bot
 * layout's own `await getBot` suspension, so entering a bot shows this bot-shaped
 * skeleton instead of the fleet skeleton from `app/loading.tsx`. The rail is a plain
 * (non-sticky) row here on purpose: it's a throwaway fallback, and keeping it free of
 * `position: sticky`/`transform` sidesteps the sticky-containing-block concern.
 */
export function BotShellSkeleton({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-col">
      {/* Phones: app bar */}
      <div
        className="sticky top-0 z-30 md:hidden"
        style={{
          background: "rgba(8,9,11,0.85)",
          backdropFilter: "blur(10px)",
          WebkitBackdropFilter: "blur(10px)",
          borderBottom: "1px solid var(--line)",
          paddingTop: "env(safe-area-inset-top)",
        }}
      >
        <div className="flex items-center gap-2 px-3" style={{ height: 52 }}>
          <Skeleton width={36} height={36} rounded="lg" />
          <Skeleton width={28} height={28} rounded="lg" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton width={130} height={14} />
            <Skeleton width={90} height={10} />
          </div>
          <Skeleton width={64} height={18} rounded="full" />
        </div>
      </div>

      {/* Desktop: header */}
      <div className="hidden px-6 pb-0 pt-5 md:block">
        <div className="flex items-start gap-4">
          <Skeleton width={48} height={48} rounded="xl" />
          <div className="min-w-0 space-y-2.5">
            <div className="flex items-center gap-3">
              <Skeleton width={170} height={22} />
              <Skeleton width={84} height={20} rounded="full" />
            </div>
            <Skeleton width={280} height={13} />
            <div className="flex items-center gap-2">
              <Skeleton width={96} height={20} rounded="md" />
              <Skeleton width={170} height={12} />
            </div>
          </div>
        </div>
      </div>

      {/* Desktop: tab rail (plain row — no sticky for the fallback) */}
      <div className="hairline-b hidden px-6 pt-4 md:block">
        <div className="flex items-center gap-1">
          {[70, 84, 96, 84, 96, 64, 68].map((w, i) => (
            <div key={i} className="px-3 py-2">
              <Skeleton width={w} height={14} />
            </div>
          ))}
        </div>
      </div>

      <div>{children}</div>

      {/* Phones: bottom tab bar */}
      <div
        className="fixed inset-x-0 bottom-0 z-40 md:hidden"
        style={{
          background: "rgba(8,9,11,0.92)",
          backdropFilter: "blur(14px)",
          WebkitBackdropFilter: "blur(14px)",
          borderTop: "1px solid var(--line)",
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
      >
        <div className="flex items-stretch" style={{ height: 56 }}>
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="flex flex-1 flex-col items-center justify-center gap-1">
              <Skeleton width={20} height={20} rounded="md" />
              <Skeleton width={26} height={8} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
