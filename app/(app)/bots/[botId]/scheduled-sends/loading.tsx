import { Skeleton, SkeletonRows } from "@/components/skeleton";

/** Scheduled sends placeholder — mirrors scheduled-sends.tsx (recap card + list). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      <div className="card space-y-2 p-4 md:p-5">
        <Skeleton width={160} height={14} />
        <Skeleton width={320} height={12} />
      </div>
      <div className="card mt-5 overflow-hidden">
        <div className="hairline-b flex items-center justify-between gap-3 px-5 py-3">
          <Skeleton width={260} height={24} rounded="md" />
          <Skeleton width={90} height={30} rounded="md" />
        </div>
        <SkeletonRows count={4} />
      </div>
    </div>
  );
}
