import { Skeleton, SkeletonRows } from "@/components/skeleton";

/** Broadcasts placeholder — mirrors broadcasts.tsx (composer card + history list). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      <div className="card space-y-3 p-4 md:p-5">
        <Skeleton width={140} height={14} />
        <Skeleton width="100%" height={110} rounded="lg" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            <Skeleton width={180} height={28} rounded="md" />
            <Skeleton width={200} height={28} rounded="md" />
          </div>
          <Skeleton width={110} height={32} rounded="md" />
        </div>
      </div>
      <div className="card mt-5 overflow-hidden">
        <div className="hairline-b flex items-center gap-3 px-5 py-3">
          <Skeleton width={90} height={14} />
          <Skeleton width={28} height={11} />
        </div>
        <SkeletonRows count={4} />
      </div>
    </div>
  );
}
