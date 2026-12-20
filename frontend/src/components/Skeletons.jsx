/**
 * Soft pulsing stone skeleton cards matching real card layouts (zero blank flashes, zero CLS).
 */

export function MealCardsSkeleton() {
  return (
    <div
      className="mt-6 space-y-5"
      role="status"
      aria-busy="true"
      aria-label="Loading upcoming meals"
    >
      <div className="h-10 w-80 max-w-full animate-pulse rounded-full bg-stone-200/60" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="flex h-52 flex-col justify-between rounded-2xl border border-stone-200/70 bg-white/70 p-5"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="h-6 w-24 animate-pulse rounded-full bg-stone-200/60" />
                <div className="h-6 w-28 animate-pulse rounded-full bg-stone-200/60" />
              </div>
              <div className="h-5 w-44 animate-pulse rounded-lg bg-stone-200/60" />
              <div className="space-y-2">
                <div className="h-3.5 w-full animate-pulse rounded bg-stone-200/60" />
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-stone-200/60" />
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-stone-100 pt-3">
              <div className="h-6 w-32 animate-pulse rounded-full bg-stone-200/60" />
              <div className="h-9 w-36 animate-pulse rounded-full bg-stone-200/60" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function QrCardSkeleton() {
  return (
    <div
      className="mt-6 rounded-2xl border border-stone-200/70 bg-white/70 p-6"
      role="status"
      aria-busy="true"
      aria-label="Loading meal QR"
    >
      <div className="h-4 w-24 animate-pulse rounded bg-stone-200/60" />
      <div className="mt-2 h-11 w-full animate-pulse rounded-2xl bg-stone-200/60" />
      <div className="mt-6 flex flex-col items-center rounded-2xl bg-stone-100/80 p-6">
        <div className="h-56 w-56 animate-pulse rounded-2xl bg-stone-200/60" />
        <div className="mt-4 h-4 w-48 animate-pulse rounded bg-stone-200/60" />
        <div className="mt-2 h-3.5 w-64 max-w-full animate-pulse rounded bg-stone-200/60" />
      </div>
      <div className="mt-4 h-11 w-full animate-pulse rounded-full bg-stone-200/60" />
    </div>
  );
}

export function WalletSkeleton() {
  return (
    <div
      className="mt-6 space-y-5"
      role="status"
      aria-busy="true"
      aria-label="Loading wallet"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200/70 bg-white/70 p-6">
        <div className="space-y-2.5">
          <div className="h-3.5 w-36 animate-pulse rounded bg-stone-200/60" />
          <div className="h-10 w-44 animate-pulse rounded-xl bg-stone-200/60" />
          <div className="h-3.5 w-48 animate-pulse rounded bg-stone-200/60" />
        </div>
        <div className="flex gap-2">
          <div className="h-10 w-32 animate-pulse rounded-full bg-stone-200/60" />
          <div className="h-10 w-36 animate-pulse rounded-full bg-stone-200/60" />
        </div>
      </div>
      <div className="space-y-2.5 rounded-2xl border border-stone-200/70 bg-white/70 p-5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center justify-between py-2">
            <div className="h-6 w-32 animate-pulse rounded-full bg-stone-200/60" />
            <div className="h-4 w-24 animate-pulse rounded bg-stone-200/60" />
            <div className="h-4 w-16 animate-pulse rounded bg-stone-200/60" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PollsSkeleton() {
  return (
    <div
      className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2"
      role="status"
      aria-busy="true"
      aria-label="Loading polls"
    >
      {[0, 1].map((i) => (
        <div
          key={i}
          className="space-y-3 rounded-2xl border border-stone-200/70 bg-white/70 p-5"
        >
          <div className="flex items-center justify-between">
            <div className="h-6 w-28 animate-pulse rounded-full bg-stone-200/60" />
            <div className="h-6 w-24 animate-pulse rounded-full bg-stone-200/60" />
          </div>
          <div className="h-5 w-2/3 animate-pulse rounded-lg bg-stone-200/60" />
          <div className="h-3.5 w-1/2 animate-pulse rounded bg-stone-200/60" />
          <div className="space-y-2 pt-2">
            <div className="h-12 w-full animate-pulse rounded-2xl bg-stone-200/60" />
            <div className="h-12 w-full animate-pulse rounded-2xl bg-stone-200/60" />
            <div className="h-12 w-full animate-pulse rounded-2xl bg-stone-200/60" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ListCardsSkeleton({ count = 2, className = 'mt-5' }) {
  return (
    <div className={`${className} space-y-4`} role="status" aria-busy="true" aria-label="Loading items">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="space-y-3 rounded-2xl border border-stone-200/70 bg-white/70 p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-2">
              <div className="h-5 w-48 animate-pulse rounded-lg bg-stone-200/60" />
              <div className="h-3.5 w-36 animate-pulse rounded bg-stone-200/60" />
            </div>
            <div className="h-6 w-20 animate-pulse rounded-full bg-stone-200/60" />
          </div>
          <div className="h-4 w-5/6 animate-pulse rounded bg-stone-200/60" />
          <div className="flex justify-end gap-2 pt-2">
            <div className="h-9 w-24 animate-pulse rounded-full bg-stone-200/60" />
            <div className="h-9 w-28 animate-pulse rounded-full bg-stone-200/60" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function PrepBoardSkeleton() {
  return (
    <div className="mt-6 space-y-5" role="status" aria-busy="true" aria-label="Loading kitchen prep board">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-32 animate-pulse rounded-2xl bg-stone-200/60" />
        ))}
      </div>
      <div className="h-28 animate-pulse rounded-2xl bg-stone-200/60" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-stone-200/60" />
        ))}
      </div>
    </div>
  );
}

export function AnalyticsSkeleton() {
  return (
    <div className="mt-6 space-y-6" role="status" aria-busy="true" aria-label="Loading analytics">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-stone-200/60" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="h-80 animate-pulse rounded-2xl bg-stone-200/60" />
        <div className="h-80 animate-pulse rounded-2xl bg-stone-200/60" />
      </div>
    </div>
  );
}

export function MenuSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-busy="true" aria-label="Loading scheduled menu">
      <div className="rounded-2xl border border-stone-200/70 bg-white/70 p-4">
        <div className="mb-4 h-6 w-48 animate-pulse rounded-lg bg-stone-200/60" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl bg-stone-200/60" />
          ))}
        </div>
      </div>
    </div>
  );
}
