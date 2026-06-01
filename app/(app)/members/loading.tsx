import { Skeleton } from "@/components/skeleton";

/** Members placeholder — mirrors the members page layout to avoid layout shift. */
export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-6 md:py-8">
      <div className="mb-5 flex items-end justify-between">
        <div className="space-y-2">
          <Skeleton width={42} height={11} />
          <Skeleton width={140} height={20} />
        </div>
        <Skeleton width={130} height={32} rounded="md" />
      </div>
      <Skeleton width={90} height={11} className="mb-2" />
      <div className="card divide-y divide-[var(--line)] overflow-hidden">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton width={34} height={34} rounded="lg" />
            <div className="flex-1 space-y-1.5">
              <Skeleton width={140} height={13} />
              <Skeleton width={200} height={11} />
            </div>
            <Skeleton width={64} height={22} rounded="md" />
          </div>
        ))}
      </div>
    </div>
  );
}
