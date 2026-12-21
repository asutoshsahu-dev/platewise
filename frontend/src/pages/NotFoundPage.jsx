import { ArrowLeft, Compass } from 'lucide-react';
import { SEMANTIC_GREEN_SUBMIT_CLS } from '../components/GlassControls';

export function NotFoundPage({ dashboardLabel = 'Back to Dashboard', onGoHome }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center justify-center px-4 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-stone-200 bg-white text-stone-500 shadow-xs">
        <Compass className="h-7 w-7" aria-hidden="true" />
      </div>
      <p className="mt-4 font-mono text-xs font-semibold uppercase tracking-widest text-stone-400">
        404 · Page not found
      </p>
      <h1 className="pw-heading mt-1 text-2xl font-bold tracking-tight text-stone-900">
        This page doesn&apos;t exist
      </h1>
      <p className="mt-2 text-sm text-stone-600">
        Check the address or head back to your dashboard.
      </p>
      <button
        type="button"
        onClick={onGoHome}
        className={`mt-6 inline-flex min-h-[44px] items-center gap-2 px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {dashboardLabel}
      </button>
    </div>
  );
}
