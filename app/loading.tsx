import { Skeleton, SkeletonBotCard } from "@/components/skeleton";

/** Fleet overview placeholder — mirrors app/page.tsx so content swaps in without shift. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1600px] px-4 pb-12 pt-6 md:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton width={42} height={11} />
          <Skeleton width={170} height={26} />
          <Skeleton width={320} height={13} />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton width={130} height={32} rounded="md" />
          <Skeleton width={120} height={32} rounded="md" />
        </div>
      </div>

      {/* Summary bar — phones (2×2 tiles) */}
      <div className="grid grid-cols-2 gap-2 md:hidden">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card space-y-2 px-4 py-3">
            <Skeleton width={70} height={9} />
            <Skeleton width={60} height={22} />
            <Skeleton width="80%" height={10} />
          </div>
        ))}
      </div>
      {/* Summary bar — desktop (single divided card) */}
      <div className="card hidden overflow-hidden md:block">
        <div className="grid grid-cols-4 divide-x divide-[var(--line)]">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="space-y-2 px-5 py-4">
              <Skeleton width={84} height={10} />
              <Skeleton width={64} height={26} />
              <Skeleton width="70%" height={11} />
            </div>
          ))}
        </div>
      </div>

      <div className="mt-8">
        <Skeleton width={120} height={14} className="mb-3" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <SkeletonBotCard key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}
