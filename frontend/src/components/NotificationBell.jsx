import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { formatTimestamp } from '../format';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { SEMANTIC_GREEN_BTN_CLS, SEMANTIC_RED_BTN_CLS } from './GlassControls';

export function NotificationBell({
  unreadCount,
  items,
  onMarkRead,
  onMarkAllRead,
  onNavigate,
  onConfirmMeal,
}) {
  const [open, setOpen] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);
  const containerRef = useRef(null);
  const prevCountRef = useRef(unreadCount);
  const [ringKey, setRingKey] = useState(0);
  const { mounted, phase } = useAnimatedPresence(open, 145);

  useEffect(() => {
    if (unreadCount > prevCountRef.current) {
      setRingKey((k) => k + 1);
    }
    prevCountRef.current = unreadCount;
  }, [unreadCount]);

  useEffect(() => {
    if (!open) return undefined;
    const onDocClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleItemClick = (item) => {
    if (!item.is_read) onMarkRead?.(item.id);
    if (item.notif_type === 'meal_confirmation_nudge' || item.notif_type === 'cutoff_reminder_30m') {
      onNavigate?.('meals');
    } else if (
      item.notif_type === 'meal_transfer_received' ||
      item.notif_type === 'meal_transfer_cancelled'
    ) {
      onNavigate?.('qr');
    } else if (item.notif_type === 'surplus_alert_sent') {
      onNavigate?.('prep');
    } else if (item.notif_type === 'canteen_scan' || item.notif_type === 'canteen_shared_used') {
      onNavigate?.('transactions');
    } else if (item.notif_type.startsWith('canteen_')) {
      onNavigate?.('pass');
    } else if (item.notif_type.startsWith('poll_')) {
      onNavigate?.('polls');
    } else if (item.notif_type === 'wallet_topup_requested') {
      onNavigate?.('requests', { section: 'topups' });
    } else if (
      item.notif_type === 'wallet_topup_approved' ||
      item.notif_type === 'wallet_topup_rejected'
    ) {
      onNavigate?.('wallet');
    } else if (item.notif_type.startsWith('special_request_')) {
      onNavigate?.('requests', { section: 'dishes' });
    } else if (
      item.notif_type.startsWith('care_request_') ||
      item.notif_type === 'student_unwell_skip'
    ) {
      onNavigate?.('complaints', { section: 'care' });
    } else if (item.notif_type.startsWith('complaint_')) {
      onNavigate?.('complaints', { section: 'complaints' });
    }
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={
          unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'
        }
        aria-expanded={open}
        className={`pw-press group relative inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border backdrop-blur-md ${
          open
            ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-800 shadow-xs'
            : 'border-stone-200/80 bg-white/80 text-stone-600 hover:border-amber-500/35 hover:bg-amber-500/12 hover:text-amber-800'
        }`}
      >
        <Bell
          key={`bell-${ringKey}`}
          className={`h-4 w-4 ${ringKey > 0 ? 'pw-bell-ring' : ''}`}
          aria-hidden="true"
        />
        {unreadCount > 0 && (
          <span
            key={`badge-${unreadCount}`}
            className="pw-badge-pop absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-bold tabular-nums text-white shadow-xs"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {mounted && (
        <div
          role="region"
          aria-label="Notifications list"
          className={`absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-stone-200/90 bg-white/95 p-3 shadow-xl backdrop-blur-xl sm:w-96 ${
            phase === 'exit' ? 'pw-popover-out-right' : 'pw-popover-in-right'
          }`}
        >
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-sm font-semibold text-stone-900">Notifications</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => onMarkAllRead?.()}
                className="pw-press inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-emerald-500/12 hover:text-emerald-800"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Mark all read
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <p className="py-6 text-center text-xs text-stone-500">You&apos;re all caught up.</p>
          ) : (
            <ul className="mt-2 max-h-80 space-y-1.5 overflow-y-auto">
              {items.map((item) => (
                <li key={item.id}>
                  <div
                    className={`w-full rounded-xl border p-2.5 ${
                      item.is_read
                        ? 'border-transparent bg-white'
                        : 'border-stone-200/90 bg-stone-50/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleItemClick(item)}
                      className="group/item w-full rounded-lg text-left transition-colors duration-150 hover:text-emerald-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-stone-900">{item.title}</p>
                        {!item.is_read && (
                          <span
                            aria-hidden="true"
                            className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-600"
                          />
                        )}
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-stone-600">
                        {item.message}
                      </p>
                      <p className="mt-1 text-[11px] tabular-nums text-stone-400">
                        {formatTimestamp(item.created_at)}
                      </p>
                    </button>
                    {(item.notif_type === 'meal_confirmation_nudge' ||
                      item.notif_type === 'cutoff_reminder_30m') &&
                      !item.is_read &&
                      item.related_id &&
                      onConfirmMeal && (
                        <div className="mt-2 flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={confirmingId === item.id}
                            onClick={async () => {
                              setConfirmingId(item.id);
                              try {
                                await onConfirmMeal(item.related_id, 'eating', item.id);
                              } finally {
                                setConfirmingId(null);
                                setOpen(false);
                              }
                            }}
                            className={`min-h-[30px] px-3 text-[11px] font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                          >
                            {confirmingId === item.id ? 'Saving...' : "I'm Eating"}
                          </button>
                          <button
                            type="button"
                            disabled={confirmingId === item.id}
                            onClick={async () => {
                              setConfirmingId(item.id);
                              try {
                                await onConfirmMeal(item.related_id, 'skipped', item.id);
                              } finally {
                                setConfirmingId(null);
                                setOpen(false);
                              }
                            }}
                            className={`min-h-[30px] px-3 text-[11px] font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                          >
                            {confirmingId === item.id ? 'Saving...' : 'Skip Meal'}
                          </button>
                        </div>
                      )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
