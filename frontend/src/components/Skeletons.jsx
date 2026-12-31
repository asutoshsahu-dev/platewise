/**
 * Layout-matched skeleton placeholders rendered during initial uncached loads
 * to prevent layout shifts (CLS) while keeping the approved rounded Emerald/Stone UI.
 */

function Shimmer({ className = '' }) {
  return (
    <div
      className={`animate-pulse rounded-xl bg-stone-200/70 motion-reduce:animate-none ${className}`}
      aria-hidden="true"
    />
  );
}

function SkeletonRegion({ label, className = 'mt-6', children }) {
  return (
    <div className={className} role="status" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function MealCardsSkeleton() {
  return (
    <SkeletonRegion label="Loading upcoming meals..." className="mt-6 space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Shimmer className="h-24 rounded-2xl" />
        <Shimmer className="h-24 rounded-2xl" />
        <Shimmer className="h-24 rounded-2xl" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Shimmer className="h-44 rounded-2xl" />
        <Shimmer className="h-44 rounded-2xl" />
        <Shimmer className="h-44 rounded-2xl" />
        <Shimmer className="h-44 rounded-2xl" />
      </div>
    </SkeletonRegion>
  );
}

export function QrCardSkeleton() {
  return (
    <SkeletonRegion label="Loading meal QR pass..." className="mx-auto mt-6 max-w-md space-y-4">
      <Shimmer className="h-12 rounded-2xl" />
      <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-xs">
        <Shimmer className="mx-auto h-5 w-36" />
        <Shimmer className="mx-auto mt-5 aspect-square w-56 rounded-2xl" />
        <Shimmer className="mx-auto mt-5 h-16 w-full rounded-2xl" />
      </div>
    </SkeletonRegion>
  );
}

export function WalletSkeleton() {
  return (
    <SkeletonRegion label="Loading wallet balance and statements..." className="mt-6 space-y-5">
      <Shimmer className="h-36 rounded-2xl" />
      <Shimmer className="h-32 rounded-2xl" />
      <div className="space-y-2.5">
        <Shimmer className="h-16 rounded-2xl" />
        <Shimmer className="h-16 rounded-2xl" />
        <Shimmer className="h-16 rounded-2xl" />
      </div>
    </SkeletonRegion>
  );
}

export function PollsSkeleton() {
  return (
    <SkeletonRegion label="Loading dish polls..." className="mt-5 space-y-4">
      <Shimmer className="h-44 rounded-2xl" />
      <Shimmer className="h-44 rounded-2xl" />
    </SkeletonRegion>
  );
}

export function ListCardsSkeleton({ className = 'mt-5', count = 3 }) {
  return (
    <SkeletonRegion label="Loading records..." className={`${className} space-y-3`}>
      {Array.from({ length: count }).map((_, idx) => (
        <Shimmer key={idx} className="h-24 rounded-2xl" />
      ))}
    </SkeletonRegion>
  );
}

export function PrepBoardSkeleton() {
  return (
    <SkeletonRegion label="Loading kitchen prep board..." className="mt-6 space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Shimmer className="h-24 rounded-2xl" />
        <Shimmer className="h-24 rounded-2xl" />
        <Shimmer className="h-24 rounded-2xl" />
        <Shimmer className="h-24 rounded-2xl" />
      </div>
      <Shimmer className="h-56 rounded-2xl" />
      <Shimmer className="h-44 rounded-2xl" />
    </SkeletonRegion>
  );
}

export function AnalyticsSkeleton() {
  return (
    <SkeletonRegion label="Loading analytics..." className="mt-6 space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Shimmer className="h-28 rounded-2xl" />
        <Shimmer className="h-28 rounded-2xl" />
        <Shimmer className="h-28 rounded-2xl sm:col-span-2" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Shimmer className="h-72 rounded-2xl" />
        <Shimmer className="h-72 rounded-2xl" />
      </div>
    </SkeletonRegion>
  );
}

export function MenuSkeleton() {
  return (
    <SkeletonRegion label="Loading menu schedule..." className="mt-0 space-y-3">
      <Shimmer className="h-12 rounded-2xl" />
      <Shimmer className="h-64 rounded-2xl" />
    </SkeletonRegion>
  );
}
