import { Skeleton, SkeletonRows } from "@/components/skeleton";

/** Bug reports placeholder — mirrors bug-reports.tsx (filter bars + report list). */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      <div className="card overflow-hidden">
        <div className="hairline-b flex items-center justify-between gap-3 px-5 py-3">
          <Skeleton width={300} height={26} rounded="md" />
          <Skeleton width={70} height={24} rounded="md" />
        </div>
        <div className="hairline-b px-5 py-2.5">
          <Skeleton width={380} height={24} rounded="md" />
        </div>
        <SkeletonRows count={5} />
      </div>
    </div>
  );
}
