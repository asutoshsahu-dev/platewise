import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  QrCode,
  ScanLine,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from './GlassControls';
import { ModalShell } from './ModalShell';

const WALKTHROUGH_STEPS = [
  {
    step: 1,
    role: 'Hostel Student',
    title: 'Student opts out of a meal before IST cutoff',
    icon: UtensilsCrossed,
    detail:
      'In My Meals, upcoming meals default to Eating. Signing in as HS-DEMO-01 lets a presenter flip an open meal to Skip with a reason (e.g. Going home) before the strict Asia/Kolkata cutoff.',
  },
  {
    step: 2,
    role: 'Hostel Student',
    title: 'Wallet receives append-only rebate credit',
    icon: Wallet,
    detail:
      'Switching to Skip atomically appends an opt_out_credit entry in integer paise (₹30 / ₹45 / ₹20 / ₹45). Balance is always SUM(delta_paise), never silently overwritten.',
  },
  {
    step: 3,
    role: 'Mess Manager',
    title: 'Kitchen Prep Board updates headcount',
    icon: ClipboardCheck,
    detail:
      'Prep Board distinguishes Confirmed Eating, Pending (default Eating), Guest Passes, and Live Dietary Counts (Veg / Non-Veg / Eggetarian / Jain) so staff cook the right batch.',
  },
  {
    step: 4,
    role: 'Hostel Student',
    title: 'Meal QR & compact HMAC pass code generated',
    icon: QrCode,
    detail:
      'Open My Meal QR to show the signed meal pass and compact PM-... fallback code. If cutoff passed and plans changed, students can transfer the pass to a friend with zero refund.',
  },
  {
    step: 5,
    role: 'Mess Manager',
    title: 'Counter Scanner verifies & blocks replays',
    icon: ScanLine,
    detail:
      'Counter Scanner verifies QR or manual code against PostgreSQL row locks, blocks opted-out or duplicate scans immediately, and handles Day Scholar Canteen QR deductions.',
  },
  {
    step: 6,
    role: 'Mess Manager',
    title: 'Analytics, Ratings & Inventory update',
    icon: BarChart3,
    detail:
      'Checked-in students unlock 1-5 star meal ratings. Forecast & Waste Analytics compares booked vs actual turnout, waste by slot, and low-rated dishes; Inventory estimates procurement.',
  },
  {
    step: 7,
    role: 'Dean / Principal',
    title: 'Executive Dashboard reflects non-PII KPIs',
    icon: CheckCircle2,
    detail:
      'The read-only Executive Dashboard summarizes participation, waste avoided (est.), meal satisfaction, grievances, donations, hygiene logs, and block metrics with zero personal student records.',
  },
];

export function WalkthroughModal({ onClose, onNavigateTab }) {
  const [idx, setIdx] = useState(0);
  const current = WALKTHROUGH_STEPS[idx];
  const Icon = current.icon;

  return (
    <ModalShell
      onClose={onClose}
      ariaLabelledBy="walkthrough-title"
      maxWidth="max-w-lg"
      panelClassName="rounded-3xl border border-stone-200 bg-white p-6 shadow-xl"
    >
      {({ requestClose, closeBtnRef }) => (
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Guided Demo Walkthrough · Step {current.step} of {WALKTHROUGH_STEPS.length}
              </p>
              <h2 id="walkthrough-title" className="pw-heading mt-0.5 text-lg font-bold text-stone-900">
                {current.title}
              </h2>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestClose}
              aria-label="Close walkthrough"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Step progress strip */}
          <div className="flex gap-1.5" aria-hidden="true">
            {WALKTHROUGH_STEPS.map((s, i) => (
              <button
                key={s.step}
                type="button"
                onClick={() => setIdx(i)}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  i === idx ? 'bg-emerald-600' : i < idx ? 'bg-emerald-200' : 'bg-stone-200'
                }`}
              />
            ))}
          </div>

          <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Role Shown
                </p>
                <p className="text-sm font-bold text-stone-900">{current.role}</p>
              </div>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-stone-700">{current.detail}</p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => setIdx((i) => Math.max(0, i - 1))}
              className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-semibold disabled:opacity-40 ${GLASS_NEUTRAL_BTN_CLS}`}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </button>

            <div className="flex items-center gap-2">
              {onNavigateTab && idx === 2 && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigateTab('prep');
                    requestClose();
                  }}
                  className={`min-h-[40px] px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  Open Prep Board
                </button>
              )}
              {onNavigateTab && idx === 4 && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigateTab('scanner');
                    requestClose();
                  }}
                  className={`min-h-[40px] px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  Open Scanner
                </button>
              )}
              {onNavigateTab && idx === 5 && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigateTab('analytics');
                    requestClose();
                  }}
                  className={`min-h-[40px] px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  Open Analytics
                </button>
              )}
              {idx < WALKTHROUGH_STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setIdx((i) => Math.min(WALKTHROUGH_STEPS.length - 1, i + 1))}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 px-5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  Next
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[40px] px-5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </ModalShell>
  );
}
