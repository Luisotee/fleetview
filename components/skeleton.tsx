import { cn } from "@/lib/utils";

/**
 * Loading placeholders. Reuses the `.shimmer` class from globals.css (its gradient
 * idles at rgba(255,255,255,0.04), so a faint block reads even between sweeps). These
 * are pure presentational components — no hooks, no `server-only` import — so they
 * render fine inside both `loading.tsx` server files and client components.
 *
 * The composed skeletons below echo the real components' markup/dimensions to keep
 * cumulative layout shift near zero when the content streams in.
 */

const ROUNDED: Record<"sm" | "md" | "lg" | "xl" | "full", string> = {
  sm: "rounded",
  md: "rounded-md",
  lg: "rounded-lg",
  xl: "rounded-xl",
  full: "rounded-full",
};

export function Skeleton({
  className = "",
  width,
  height,
  rounded = "md",
}: {
  className?: string;
  width?: number | string;
  height?: number | string;
  rounded?: keyof typeof ROUNDED;
}) {
  return (
    <div aria-hidden className={cn("shimmer", ROUNDED[rounded], className)} style={{ width, height }} />
  );
}

export function SkeletonText({
  width = "100%",
  className = "",
}: {
  width?: number | string;
  className?: string;
}) {
  return <Skeleton height={11} width={width} className={className} />;
}

/** Mirrors the KPI primitive (card px-4 py-3). */
export function SkeletonKpi() {
  return (
    <div className="card px-4 py-3">
      <div className="flex items-center justify-between">
        <Skeleton width={84} height={9} />
        <Skeleton width={13} height={13} rounded="sm" />
      </div>
      <Skeleton width={96} height={22} className="mt-2" />
      <Skeleton width={120} height={10} className="mt-1.5" />
    </div>
  );
}

export function SkeletonKpiRow({ count = 3 }: { count?: number }) {
  return (
    <div className="mb-5 hidden grid-cols-3 gap-3 md:grid">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonKpi key={i} />
      ))}
    </div>
  );
}

/** Mirrors bot-card.tsx: avatar + name + channel pills + 3-stat grid + footer. */
export function SkeletonBotCard() {
  return (
    <div className="card relative block overflow-hidden">
      <Skeleton className="absolute inset-x-0 top-0 h-px" rounded="sm" />
      <div className="p-4 md:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Skeleton width={40} height={40} rounded="xl" />
            <div className="min-w-0 space-y-1.5">
              <Skeleton width={120} height={14} />
              <Skeleton width={160} height={11} />
            </div>
          </div>
          <Skeleton width={64} height={18} rounded="full" />
        </div>
        <div className="mt-4 flex gap-1.5">
          <Skeleton width={84} height={20} rounded="md" />
          <Skeleton width={72} height={20} rounded="md" />
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton width="70%" height={9} />
              <Skeleton width="50%" height={16} />
            </div>
          ))}
        </div>
        <div className="hairline-t mt-4 flex items-center justify-between pt-4">
          <Skeleton width={72} height={11} />
          <Skeleton width={64} height={11} />
          <Skeleton width={40} height={11} />
        </div>
      </div>
    </div>
  );
}

/** Generic icon + two-line + trailing-badge rows (KB table, conversation list). */
export function SkeletonRows({ count = 6, className = "" }: { count?: number; className?: string }) {
  return (
    <div className={className}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="hairline-b flex items-center gap-3 px-4 py-3 last:border-b-0">
          <Skeleton width={32} height={32} rounded="md" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton width="55%" height={12} />
            <Skeleton width="32%" height={10} />
          </div>
          <Skeleton width={56} height={18} rounded="full" />
        </div>
      ))}
    </div>
  );
}
