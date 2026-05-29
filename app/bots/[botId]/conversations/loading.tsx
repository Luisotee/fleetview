import { Skeleton, SkeletonRows } from "@/components/skeleton";

/** Conversations placeholder — mirrors the master/detail grid in conversations.tsx. */
export default function Loading() {
  return (
    <div className="px-3 py-3 md:px-6 md:py-6">
      <div className="grid h-[calc(100dvh_-_132px_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] grid-cols-1 md:h-[calc(100vh_-_220px)] lg:grid-cols-[360px_1fr]">
        {/* List */}
        <div className="card mb-4 flex max-h-full flex-col overflow-hidden max-md:h-full lg:mb-0 lg:mr-4">
          <div className="hairline-b flex flex-col gap-2.5 px-4 py-3">
            <div className="flex items-center justify-between">
              <Skeleton width={120} height={14} />
              <Skeleton width={56} height={10} />
            </div>
            <Skeleton width="100%" height={32} rounded="md" />
          </div>
          <SkeletonRows count={8} className="flex-1 overflow-hidden" />
        </div>

        {/* Transcript */}
        <div className="card hidden flex-col overflow-hidden lg:flex">
          <div className="hairline-b flex items-center gap-3 px-5 py-3">
            <Skeleton width={32} height={32} rounded="md" />
            <div className="space-y-1.5">
              <Skeleton width={140} height={13} />
              <Skeleton width={90} height={10} />
            </div>
          </div>
          <div className="grid-bg flex-1 space-y-4 px-6 py-5">
            <Skeleton width="55%" height={44} rounded="xl" />
            <div className="flex justify-end">
              <Skeleton width="45%" height={36} rounded="xl" />
            </div>
            <Skeleton width="62%" height={56} rounded="xl" />
            <div className="flex justify-end">
              <Skeleton width="38%" height={28} rounded="xl" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
