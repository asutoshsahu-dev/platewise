import { useEffect, useState } from 'react';
import { LogOut, MoreHorizontal, UserCircle2, X } from 'lucide-react';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';

export function MobileBottomNav({
  primaryTabs,
  overflowTabs = [],
  activeTab,
  onSelectTab,
  onPrefetchTab,
  onOpenAccount,
  onLogout,
  user,
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const { mounted, phase } = useAnimatedPresence(moreOpen, 180);

  const overflowBadgeTotal = overflowTabs.reduce((sum, t) => sum + (Number(t.badge) || 0), 0);
  const activeInOverflow = overflowTabs.some((t) => t.id === activeTab);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  const handleSelectOverflow = (id) => {
    setMoreOpen(false);
    onSelectTab(id);
  };

  return (
    <>
      <nav
        aria-label="Mobile navigation"
        className="pw-safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto flex max-w-lg items-stretch justify-around px-1">
          {primaryTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onTouchStart={() => onPrefetchTab?.(tab.id)}
                onMouseEnter={() => onPrefetchTab?.(tab.id)}
                onClick={() => {
                  setMoreOpen(false);
                  onSelectTab(tab.id);
                }}
                aria-current={active ? 'page' : undefined}
                className={`pw-press relative flex min-h-[60px] min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] leading-none ${
                  active ? 'font-semibold text-emerald-800' : 'font-medium text-stone-500'
                }`}
              >
                <span
                  className={`relative flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                    active ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200' : ''
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  {tab.badge > 0 && (
                    <span
                      key={tab.badge}
                      className="pw-badge-pop absolute right-1 top-0 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[9px] font-bold tabular-nums text-white"
                    >
                      {tab.badge > 9 ? '9+' : tab.badge}
                    </span>
                  )}
                </span>
                <span className="truncate">{tab.shortLabel || tab.label}</span>
              </button>
            );
          })}

          {overflowTabs.length > 0 && (
            <button
              type="button"
              onTouchStart={() => overflowTabs.forEach((t) => onPrefetchTab?.(t.id))}
              onMouseEnter={() => overflowTabs.forEach((t) => onPrefetchTab?.(t.id))}
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-label={overflowBadgeTotal > 0 ? `More menu (${overflowBadgeTotal} unread)` : 'More menu'}
              className={`pw-press relative flex min-h-[60px] min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] leading-none ${
                moreOpen || activeInOverflow ? 'font-semibold text-emerald-800' : 'font-medium text-stone-500'
              }`}
            >
              <span
                className={`relative flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                  moreOpen || activeInOverflow
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
                    : ''
                }`}
              >
                <MoreHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
                {overflowBadgeTotal > 0 && (
                  <span
                    key={overflowBadgeTotal}
                    className="pw-badge-pop absolute right-1 top-0 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[9px] font-bold tabular-nums text-white"
                  >
                    {overflowBadgeTotal > 9 ? '9+' : overflowBadgeTotal}
                  </span>
                )}
              </span>
              <span>More</span>
            </button>
          )}
        </div>
      </nav>

      {mounted && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="More navigation options"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
          className={`fixed inset-0 z-50 flex items-end bg-stone-950/50 backdrop-blur-xs lg:hidden ${
            phase === 'exit' ? 'pw-modal-backdrop-out' : 'pw-modal-backdrop-in'
          }`}
        >
          <div
            className={`pw-safe-bottom mx-auto w-full max-w-xl rounded-t-3xl border-t border-stone-200 bg-white px-4 pb-5 pt-3 shadow-2xl ${
              phase === 'exit' ? 'pw-sheet-out' : 'pw-sheet-in'
            }`}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-stone-300" aria-hidden="true" />
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="min-w-0">
                <p className="pw-heading truncate text-base font-bold text-stone-900">{user?.name}</p>
                <p className="truncate text-xs text-stone-500">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="pw-press inline-flex h-10 w-10 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <ul className="mt-3 grid grid-cols-2 gap-2">
              {overflowTabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <li key={tab.id}>
                    <button
                      type="button"
                      onTouchStart={() => onPrefetchTab?.(tab.id)}
                      onMouseEnter={() => onPrefetchTab?.(tab.id)}
                      onClick={() => handleSelectOverflow(tab.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`pw-press flex min-h-[52px] w-full items-center gap-2.5 rounded-2xl border px-3.5 text-left text-sm ${
                        active
                          ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-800'
                          : 'border-stone-200 bg-stone-50/70 font-medium text-stone-800 hover:bg-white'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-700' : 'text-stone-500'}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate">{tab.shortLabel || tab.label}</span>
                      {tab.badge > 0 && (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-amber-600 px-1.5 text-[10px] font-bold tabular-nums text-white">
                          {tab.badge > 9 ? '9+' : tab.badge}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-stone-100 pt-3">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenAccount?.();
                }}
                className="pw-press flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-stone-200 bg-white text-sm font-semibold text-stone-800 hover:bg-stone-50"
              >
                <UserCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onLogout?.();
                }}
                className="pw-press flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-rose-200 bg-rose-50 text-sm font-semibold text-rose-700 hover:bg-rose-100"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
