import { Skeleton, SkeletonKpiRow, SkeletonRows } from "@/components/skeleton";

/** Knowledge-base placeholder — mirrors knowledge-base.tsx. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      {/* Phones: 3-up stats */}
      <div className="mb-4 grid grid-cols-3 gap-2 md:hidden">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="card space-y-1.5 px-3 py-2.5">
            <Skeleton width="55%" height={9} />
            <Skeleton width="45%" height={18} />
          </div>
        ))}
      </div>

      {/* Desktop: KPIs */}
      <SkeletonKpiRow count={3} />

      {/* Dropzone. No staged-queue placeholder on purpose: the queue is client-only
          state and is always empty on a fresh navigation, so a skeleton for it would
          introduce layout shift rather than prevent it. */}
      <div className="card" style={{ borderStyle: "dashed" }}>
        <div className="flex items-center justify-between gap-4 p-4 md:gap-5 md:p-5">
          <div className="flex items-center gap-3 md:gap-4">
            <Skeleton width={44} height={44} rounded="xl" />
            <div className="space-y-1.5">
              <Skeleton width={120} height={14} />
              <Skeleton width={260} height={12} />
              <Skeleton width={200} height={11} />
            </div>
          </div>
          <Skeleton width={124} height={32} rounded="md" />
        </div>
      </div>

      {/* Documents table */}
      <div className="card mt-5 overflow-hidden">
        <div className="hairline-b flex items-center gap-3 px-5 py-3">
          <Skeleton width={100} height={14} />
          <Skeleton width={28} height={11} />
        </div>
        <SkeletonRows count={6} />
      </div>
    </div>
  );
}
