import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChefHat,
  ClipboardCheck,
  Clock,
  CreditCard,
  HeartPulse,
  QrCode,
  ShieldAlert,
  Trash2,
  Utensils,
  Vote,
} from 'lucide-react';
import {
  formatIstDateTimeTooltip,
  formatRelativeTimeAgo,
  SURPLUS_TARGET_LABELS,
} from '../format';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { SEMANTIC_GREEN_BTN_CLS, SEMANTIC_RED_BTN_CLS } from './GlassControls';

function normalizeNotifCopy(text) {
  return String(text || '')
    .replace(/\bIST\s+IST\b/gi, 'IST')
    .replace(/\bOVERDUE SLA #(\d+):/gi, '7-Day Overdue · Issue #$1:')
    .replace(/\b1 plates\b/gi, '1 plate')
    .replace(/\bDispatched to both\b/gi, `Dispatched to ${SURPLUS_TARGET_LABELS.both}`)
    .replace(/\bDispatched to staff_guards\b/gi, `Dispatched to ${SURPLUS_TARGET_LABELS.staff_guards}`)
    .replace(/\bDispatched to ngo_volunteers\b/gi, `Dispatched to ${SURPLUS_TARGET_LABELS.ngo_volunteers}`)
    .replace(/\.00\b/g, (m, idx, full) => {
      const prev = full.slice(Math.max(0, idx - 12), idx);
      return prev.includes('₹') ? '' : m;
    });
}

function getNotifMeta(item) {
  const t = String(item.notif_type || '');
  const titleLower = String(item.title || '').toLowerCase();

  // Demote stale past-cutoff reminders so they never remain stuck as Action Needed / Urgent.
  if (
    item.is_expired &&
    (t === 'cutoff_reminder_30m' || t === 'meal_confirmation_nudge')
  ) {
    return {
      tone: 'stone',
      urgent: false,
      icon: Clock,
      iconWrap: 'bg-stone-100 text-stone-500 ring-1 ring-inset ring-stone-200',
      chipLabel: 'Cutoff passed',
      chipCls: 'bg-stone-100 text-stone-600 border-stone-200',
    };
  }

  if (t === 'dean_urgent_grievance' || t === 'dean_overdue_grievance') {
    return {
      tone: 'rose',
      urgent: true,
      icon: AlertTriangle,
      iconWrap: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
      chipLabel: t === 'dean_overdue_grievance' ? 'Overdue' : 'Urgent',
      chipCls: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  }

  if (t === 'dean_kitchen_hygiene' || t === 'dean_food_safety') {
    return {
      tone: 'amber',
      urgent: true,
      icon: t === 'dean_food_safety' ? ShieldAlert : ClipboardCheck,
      iconWrap: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200',
      chipLabel: t === 'dean_food_safety' ? 'Food Safety' : 'Hygiene',
      chipCls: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }

  if (t === 'dean_institutional_update') {
    return {
      tone: 'emerald',
      urgent: false,
      icon: CheckCircle2,
      iconWrap: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
      chipLabel: 'Update',
      chipCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }

  if (
    t === 'complaint_escalated' ||
    t === 'care_request_created' ||
    t === 'student_unwell_skip' ||
    t === 'canteen_frozen' ||
    t === 'canteen_empty' ||
    titleLower.includes('overdue') ||
    titleLower.includes('urgent')
  ) {
    return {
      tone: 'rose',
      urgent: true,
      icon: t.startsWith('care_') || t === 'student_unwell_skip' ? HeartPulse : AlertTriangle,
      iconWrap: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
      chipLabel: t === 'complaint_escalated' || titleLower.includes('overdue') ? 'Overdue' : 'Urgent',
      chipCls: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  }

  if (t === 'wallet_topup_requested') {
    return {
      tone: 'amber',
      urgent: false,
      icon: CreditCard,
      iconWrap: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200',
      chipLabel: 'Pending',
      chipCls: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }

  if (t === 'special_request_created' || t === 'special_request_accepted') {
    return {
      tone: 'amber',
      urgent: false,
      icon: ChefHat,
      iconWrap: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200',
      chipLabel: t === 'special_request_accepted' ? 'Awaiting Payment' : 'Pending',
      chipCls: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }

  if (t === 'wallet_topup_rejected' || t === 'special_request_rejected' || t === 'special_request_refunded') {
    return {
      tone: 'rose',
      urgent: false,
      icon: AlertTriangle,
      iconWrap: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
      chipLabel: t.endsWith('refunded') ? 'Refunded' : 'Declined',
      chipCls: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  }

  if (t === 'meal_confirmation_nudge' || t === 'cutoff_reminder_30m' || t === 'canteen_low_balance') {
    return {
      tone: 'amber',
      urgent: t === 'cutoff_reminder_30m',
      icon: Clock,
      iconWrap: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200',
      chipLabel: t === 'canteen_low_balance' ? 'Low Balance' : 'Action Needed',
      chipCls: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }

  if (t === 'complaint_created' || t === 'complaint_updated') {
    const isResolved = titleLower.includes('resolved');
    return {
      tone: isResolved ? 'emerald' : 'amber',
      urgent: titleLower.includes('high') || titleLower.includes('urgent'),
      icon: isResolved ? CheckCircle2 : AlertTriangle,
      iconWrap: isResolved
        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
        : 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200',
      chipLabel: isResolved ? 'Resolved' : t === 'complaint_updated' ? 'Updated' : 'Pending',
      chipCls: isResolved
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }

  if (t === 'surplus_alert_sent') {
    return {
      tone: 'emerald',
      urgent: false,
      icon: Utensils,
      iconWrap: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
      chipLabel: 'Surplus',
      chipCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }

  if (t.startsWith('poll_')) {
    return {
      tone: 'emerald',
      urgent: false,
      icon: Vote,
      iconWrap: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
      chipLabel: t === 'poll_tie' ? 'Tie' : 'Poll',
      chipCls:
        t === 'poll_tie'
          ? 'bg-amber-50 text-amber-800 border-amber-200'
          : 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }

  if (t.startsWith('meal_transfer_') || t === 'canteen_scan' || t === 'canteen_shared_used') {
    return {
      tone: 'emerald',
      urgent: false,
      icon: QrCode,
      iconWrap: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
      chipLabel: t.startsWith('meal_transfer_') ? 'Pass' : 'Scan',
      chipCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }

  const isApproved =
    t === 'wallet_topup_approved' || t === 'special_request_paid' || t === 'special_request_prepared';
  return {
    tone: 'emerald',
    urgent: false,
    icon: CheckCircle2,
    iconWrap: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
    chipLabel: isApproved ? 'Approved' : null,
    chipCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  };
}

export function NotificationBell({
  unreadCount,
  items,
  userRole = null,
  onMarkRead,
  onMarkAllRead,
  onClearAll,
  onNavigate,
  onConfirmMeal,
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('all'); // 'all' | 'unread' | 'urgent'
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);
  const [nowMs, setNowMs] = useState(0);
  const containerRef = useRef(null);
  const prevCountRef = useRef(unreadCount);
  const [ringKey, setRingKey] = useState(0);
  const { mounted, phase } = useAnimatedPresence(open, 145);

  useEffect(() => {
    setNowMs(Date.now());
    if (!open) setConfirmClear(false);
  }, [open, items]);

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

  const urgentCount = useMemo(
    () => (items || []).filter((it) => getNotifMeta(it).urgent).length,
    [items],
  );

  const visibleItems = useMemo(() => {
    const list = items || [];
    if (filter === 'unread') return list.filter((it) => !it.is_read);
    if (filter === 'urgent') return list.filter((it) => getNotifMeta(it).urgent);
    return list;
  }, [items, filter]);

  const handleItemClick = (item) => {
    if (!item.is_read) onMarkRead?.(item.id);
    if (userRole === 'dean') {
      onNavigate?.('executive');
      setOpen(false);
      return;
    }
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
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        className={`pw-press group relative inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border ${
          open
            ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 shadow-xs'
            : 'border-stone-200 bg-white text-stone-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800'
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
          className={`fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+3.85rem)] z-50 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 ${
            phase === 'exit' ? 'pw-popover-out-right' : 'pw-popover-in-right'
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
            <h2 className="pw-heading text-sm font-bold text-stone-900">Notifications</h2>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => onMarkAllRead?.()}
                  className="pw-press inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark all read
                </button>
              )}
              {(items || []).length > 0 && onClearAll && (
                confirmClear ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClear(false);
                      onClearAll();
                    }}
                    className="pw-press inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    Confirm
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="pw-press inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-stone-500 hover:bg-stone-100 hover:text-stone-800"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Clear all
                  </button>
                )
              )}
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Filter notifications"
            className="mt-2.5 flex items-center gap-1.5"
          >
            {[
              { id: 'all', label: `All (${(items || []).length})` },
              { id: 'unread', label: `Unread (${unreadCount})` },
              { id: 'urgent', label: `Urgent (${urgentCount})` },
            ].map((pill) => {
              const active = filter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(pill.id)}
                  className={`pw-press rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors ${
                    active
                      ? pill.id === 'urgent'
                        ? 'border-rose-300 bg-rose-50 text-rose-800'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {visibleItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <CheckCircle2 className="h-7 w-7 text-emerald-500/70" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-stone-700">You&apos;re all caught up</p>
              {filter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="mt-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                >
                  Show all notifications
                </button>
              )}
            </div>
          ) : (
            <ul className="pw-scrollbar mt-2.5 max-h-80 space-y-1.5 overflow-y-auto pr-1">
              {visibleItems.map((item) => {
                const meta = getNotifMeta(item);
                const Icon = meta.icon;
                const cleanTitle = normalizeNotifCopy(item.title);
                const cleanMessage = normalizeNotifCopy(item.message);
                const relTime = nowMs ? formatRelativeTimeAgo(item.created_at, nowMs) : '';
                const exactTime = formatIstDateTimeTooltip(item.created_at);
                const tintBg =
                  item.is_expired
                    ? 'border-stone-100 bg-stone-50/70 opacity-80'
                    : !item.is_read
                      ? meta.tone === 'rose'
                        ? 'border-rose-200/80 bg-rose-50/50'
                        : meta.tone === 'amber'
                          ? 'border-amber-200/80 bg-amber-50/45'
                          : 'border-emerald-200/80 bg-emerald-50/45'
                      : 'border-stone-100 bg-white hover:bg-stone-50';

                return (
                  <li key={item.id}>
                    <div className={`w-full rounded-xl border p-2.5 transition-colors ${tintBg}`}>
                      <button
                        type="button"
                        onClick={() => handleItemClick(item)}
                        className="flex w-full items-start gap-2.5 text-left"
                      >
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.iconWrap}`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold leading-snug text-stone-900">
                              {cleanTitle}
                            </p>
                            {!item.is_read && (
                              <span
                                aria-label="Unread"
                                className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                                  meta.tone === 'rose'
                                    ? 'bg-rose-600'
                                    : meta.tone === 'amber'
                                      ? 'bg-amber-600'
                                      : 'bg-emerald-600'
                                }`}
                              />
                            )}
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-stone-600">
                            {cleanMessage}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {meta.chipLabel && (
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.chipCls}`}
                              >
                                {meta.chipLabel}
                              </span>
                            )}
                            <span
                              title={exactTime}
                              className="text-[11px] tabular-nums text-stone-400"
                            >
                              {relTime || exactTime}
                            </span>
                          </div>
                        </div>
                      </button>

                      {(item.notif_type === 'meal_confirmation_nudge' ||
                        item.notif_type === 'cutoff_reminder_30m') &&
                        !item.is_expired &&
                        !item.is_read &&
                        item.related_id &&
                        onConfirmMeal && (
                          <div className="mt-2 flex items-center gap-1.5 pl-10">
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
                              {confirmingId === item.id ? 'Saving...' : 'Keep Eating'}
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
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
