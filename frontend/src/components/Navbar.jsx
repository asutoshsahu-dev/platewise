import { QrCode, ScanLine, UserCircle2, UtensilsCrossed } from 'lucide-react';
import { formatRupeesFromPaise } from '../format';
import { SEMANTIC_GREEN_SUBMIT_CLS } from './GlassControls';
import { NotificationBell } from './NotificationBell';

export function Navbar({
  user,
  activeMeta,
  onNavigate,
  onPrefetchTab,
  onOpenAccount,
  notifications,
  onMarkNotifRead,
  onMarkAllNotifRead,
  onClearAllNotif,
  onConfirmMeal,
  balancePaise = null,
}) {
  const isManager = user.role === 'manager';
  const isDean = user.role === 'dean';
  const isDayScholar = user.role === 'day_scholar';

  return (
    <header className="pw-safe-top sticky top-0 z-20 border-b border-stone-200/80 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6 lg:px-8">
        {/* Mobile Brand + Active View Title */}
        <button
          type="button"
          onClick={() =>
            onNavigate?.(
              isDean ? 'executive' : isManager ? 'prep' : isDayScholar ? 'pass' : 'meals',
            )
          }
          aria-label="Go to PlateWise home"
          className="flex min-w-0 items-center gap-2.5 text-left lg:hidden"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
            <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="pw-heading block truncate text-[15px] font-bold leading-tight text-stone-900">
              {activeMeta?.shortLabel || activeMeta?.label || 'PlateWise'}
            </span>
            <span className="block truncate text-[10px] font-medium uppercase tracking-wider text-stone-500">
              {isDean ? 'Executive' : isManager ? 'Kitchen Console' : isDayScholar ? 'Canteen' : 'Student Mess'}
            </span>
          </div>
        </button>

        {/* Desktop Context Breadcrumb */}
        <div className="hidden min-w-0 items-center gap-2 text-sm lg:flex">
          <span className="font-medium text-stone-500">
            {isDean ? 'Institutional' : isManager ? 'Kitchen Console' : isDayScholar ? 'Canteen Pass' : 'Student Mess'}
          </span>
          <span className="text-stone-300" aria-hidden="true">
            /
          </span>
          <span className="pw-heading truncate font-semibold text-stone-900">
            {activeMeta?.navLabel || activeMeta?.label || 'PlateWise'}
          </span>
        </div>

        {/* Right Actions */}
        <div className="flex shrink-0 items-center gap-2">
          {!isManager && !isDean && balancePaise != null && (
            <button
              type="button"
              onClick={() => onNavigate?.(isDayScholar ? 'pass' : 'wallet')}
              className="pw-press inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold tabular-nums text-emerald-800 hover:bg-emerald-100 lg:hidden"
              aria-label={`Balance ${formatRupeesFromPaise(balancePaise)}`}
            >
              {formatRupeesFromPaise(balancePaise)}
            </button>
          )}

          {isManager && activeMeta?.id !== 'scanner' && (
            <button
              type="button"
              onMouseEnter={() => onPrefetchTab?.('scanner')}
              onFocus={() => onPrefetchTab?.('scanner')}
              onClick={() => onNavigate?.('scanner')}
              className={`hidden min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-semibold lg:inline-flex ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
              Open Scanner
            </button>
          )}

          {!isManager && !isDean && !isDayScholar && activeMeta?.id !== 'qr' && (
            <button
              type="button"
              onMouseEnter={() => onPrefetchTab?.('qr')}
              onFocus={() => onPrefetchTab?.('qr')}
              onClick={() => onNavigate?.('qr')}
              className="pw-press hidden min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-800 backdrop-blur-sm hover:border-emerald-500/40 hover:bg-emerald-500/25 lg:inline-flex"
            >
              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
              My Meal QR
            </button>
          )}

          <NotificationBell
            unreadCount={notifications?.unread_count ?? 0}
            items={notifications?.items ?? []}
            userRole={user.role}
            onMarkRead={onMarkNotifRead}
            onMarkAllRead={onMarkAllNotifRead}
            onClearAll={onClearAllNotif}
            onNavigate={onNavigate}
            onConfirmMeal={onConfirmMeal}
          />

          <button
            type="button"
            onClick={onOpenAccount}
            aria-label="Account settings"
            className="pw-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-200/80 bg-white text-emerald-700 hover:border-emerald-300 hover:bg-emerald-50 lg:hidden"
          >
            <UserCircle2 className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
