import { Skeleton } from "@/components/skeleton";

/** Prompt editor placeholder — mirrors prompt-editor.tsx. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-[1500px] px-4 pb-24 pt-6 md:px-6 md:pb-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_320px]">
        {/* Editor */}
        <div className="card overflow-hidden">
          <div className="hairline-b flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-3">
              <Skeleton width={30} height={30} rounded="md" />
              <div className="space-y-1.5">
                <Skeleton width={120} height={13} />
                <Skeleton width={200} height={11} />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Skeleton width={120} height={26} rounded="md" />
              <Skeleton width={70} height={26} rounded="md" />
            </div>
          </div>
          <div
            className="grid grid-cols-[44px_1fr] gap-4 p-4"
            style={{ background: "#0b0e14", minHeight: 320 }}
          >
            <div className="space-y-2">
              {Array.from({ length: 12 }, (_, i) => (
                <Skeleton key={i} width={16} height={11} />
              ))}
            </div>
            <div className="space-y-2.5">
              {Array.from({ length: 12 }, (_, i) => (
                <Skeleton key={i} width={`${[82, 64, 90, 48, 74, 88, 56, 70, 84, 60, 78, 44][i]}%`} height={11} />
              ))}
            </div>
          </div>
          <div className="hairline-t flex items-center justify-between px-5 py-2">
            <Skeleton width={220} height={11} />
            <Skeleton width={120} height={11} />
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          <div className="card p-5">
            <Skeleton width={60} height={10} className="mb-3" />
            <div className="space-y-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex items-center justify-between">
                  <Skeleton width={100} height={12} />
                  <Skeleton width={70} height={12} />
                </div>
              ))}
            </div>
          </div>
          <div className="card p-5">
            <Skeleton width={50} height={10} className="mb-3" />
            <div className="space-y-2">
              <Skeleton width="100%" height={11} />
              <Skeleton width="90%" height={11} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
