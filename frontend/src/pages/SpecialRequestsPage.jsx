import { useCallback, useEffect, useState } from 'react';
import { ChefHat, Plus, RefreshCw, Wallet, X } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import { Collapsible } from '../components/Collapsible';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  GlassSegmented,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { ManagerTopupsSection } from '../components/ManagerTopupsSection';
import { ListCardsSkeleton } from '../components/Skeletons';
import { SpecialRequestCard } from '../components/SpecialRequestCard';
import { useToast } from '../context/ToastContext';
import { formatRupeesFromPaise, getIstDateStr } from '../format';
import { useValueChangeFlash } from '../hooks/useValueChangeFlash';

const SLOT_CHIPS = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'snacks', label: 'Snacks' },
  { value: 'dinner', label: 'Dinner' },
];

const REQUEST_TYPE_CHIPS = [
  { value: 'Off-Menu Dish', label: 'Off-Menu Dish' },
  { value: 'Fasting / Vrat Plate', label: 'Fasting / Vrat Plate' },
  { value: 'Sick / Bland Diet', label: 'Sick / Bland Diet' },
  { value: 'Early/Late Meal Pack', label: 'Early/Late Meal Pack' },
];

const DIET_PILLS = [
  { value: 'Veg', label: 'Veg', tone: 'emerald' },
  { value: 'Egg', label: 'Egg', tone: 'amber' },
  { value: 'Non-Veg', label: 'Non-Veg', tone: 'rose' },
];

export function SpecialRequestsPage({
  token,
  user,
  sectionParam = '',
  onSectionChange,
  onBalanceChange,
  onNotificationsChange,
}) {
  const { showToast } = useToast();
  const isManager = user.role === 'manager';
  const [section, setSection] = useState(
    isManager && sectionParam === 'topups' ? 'topups' : 'dishes',
  );
  const [showForm, setShowForm] = useState(false);
  const reqKey = userCacheKey(token, 'special-requests');
  const topupsKey = userCacheKey(token, 'wallet-topups');
  const walletKey = userCacheKey(token, 'wallet');
  const initialRequests = readCacheData(reqKey);
  const initialTopups = readCacheData(topupsKey);
  const initialWallet = readCacheData(walletKey);
  const [requests, setRequests] = useState(() => initialRequests ?? []);
  const [walletBalance, setWalletBalance] = useState(() => initialWallet?.balance_paise ?? null);
  const [loading, setLoading] = useState(() => initialRequests === undefined);
  const [busyId, setBusyId] = useState(null);
  const [pendingTopupCount, setPendingTopupCount] = useState(() =>
    Array.isArray(initialTopups) ? initialTopups.filter((t) => t.status === 'pending').length : 0,
  );
  const balanceFlash = useValueChangeFlash(walletBalance);
  const [form, setForm] = useState({
    requestType: 'Off-Menu Dish',
    dietTag: 'Veg',
    dishName: '',
    mealDate: getIstDateStr(1),
    mealType: 'snacks',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isManager) return;
    if (sectionParam === 'topups' || sectionParam === 'dishes') {
      setSection(sectionParam);
    }
  }, [isManager, sectionParam]);

  const changeSection = (next) => {
    setSection(next);
    onSectionChange?.(next);
  };

  const loadData = useCallback(async (signal) => {
    try {
      if (!isManager) {
        const [reqList, wallet] = await Promise.all([
          api.getSpecialRequests(token, { signal }),
          api.getWallet(token, { signal }),
        ]);
        if (signal?.aborted) return;
        writeCache(reqKey, reqList);
        writeCache(walletKey, wallet);
        setRequests(reqList);
        if (reqList.length === 0) {
          setShowForm(true);
        }
        setWalletBalance(wallet.balance_paise);
        onBalanceChange?.(wallet.balance_paise);
      } else {
        const [reqList, topups] = await Promise.all([
          api.getSpecialRequests(token, { signal }),
          api.getWalletTopups(token, { signal }).catch(() => []),
        ]);
        if (signal?.aborted) return;
        writeCache(reqKey, reqList);
        if (Array.isArray(topups)) {
          writeCache(topupsKey, topups);
          setPendingTopupCount(topups.filter((t) => t.status === 'pending').length);
        }
        setRequests(reqList);
      }
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      showToast({ tone: 'rose', text: err.message || 'Failed to load requests.' });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, isManager, showToast, onBalanceChange, reqKey, walletKey, topupsKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleCreate = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const composedNotes = [
        `[${form.requestType} · ${form.dietTag}]`,
        form.notes.trim(),
      ]
        .filter(Boolean)
        .join(' ');
      await api.createSpecialRequest(token, {
        dish_name: form.dishName.trim(),
        meal_date: form.mealDate,
        meal_type: form.mealType,
        notes: composedNotes,
      });
      setForm((p) => ({ ...p, dishName: '', notes: '' }));
      setShowForm(false);
      showToast({ tone: 'emerald', text: 'Request sent for manager approval.' });
      await loadData();
      onNotificationsChange?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not submit request.' });
    } finally {
      setSubmitting(false);
    }
  };

  const runAction = async (id, fn, successText) => {
    setBusyId(id);
    try {
      await fn();
      showToast({ tone: 'emerald', text: successText });
      await loadData();
      onNotificationsChange?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Action failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const pendingDishCount = requests.filter(
    (r) => r.status === 'pending_approval' || r.status === 'paid',
  ).length;

  return (
    <div
      className={`mx-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8 ${isManager ? 'max-w-6xl' : 'max-w-5xl'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            {isManager ? 'Requests & Top-Ups' : 'Special Meal Requests'}
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {isManager
              ? 'Review off-menu dish requests, special diet opt-ins, and wallet top-up proofs.'
              : 'Request an off-menu dish or special diet. Pay only after the kitchen accepts and sets the price.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isManager && walletBalance != null && (
            <span className="relative inline-flex min-h-[40px] shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-full border border-stone-200/80 bg-white/80 px-4 text-sm font-bold tabular-nums text-stone-900 backdrop-blur-md">
              {balanceFlash.direction && (
                <span
                  key={balanceFlash.key}
                  aria-hidden="true"
                  className={`pw-flash-ring absolute inset-0 rounded-full border-2 ${
                    balanceFlash.direction === 'up'
                      ? 'pw-flash-up border-emerald-500/70 bg-emerald-500/15'
                      : 'pw-flash-down border-rose-500/70 bg-rose-500/15'
                  }`}
                />
              )}
              <Wallet className="relative h-4 w-4 text-emerald-600" aria-hidden="true" />
              <span className="relative">{formatRupeesFromPaise(walletBalance)}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => loadData()}
            aria-label="Refresh requests"
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          {!isManager && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${
                showForm ? GLASS_NEUTRAL_BTN_CLS : SEMANTIC_GREEN_SUBMIT_CLS
              }`}
            >
              {showForm ? (
                <>
                  <X className="h-4 w-4" aria-hidden="true" />
                  Hide Form
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New Request
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {isManager && (
        <div className="mt-5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <GlassSegmented
            ariaLabel="Requests and wallet top-up tabs"
            value={section}
            onChange={changeSection}
            nowrap
            options={[
              {
                value: 'dishes',
                label: `Special Dishes (${pendingDishCount})`,
                mobileLabel: `Dishes (${pendingDishCount})`,
                icon: ChefHat,
              },
              {
                value: 'topups',
                label: `Top-Up Approvals (${pendingTopupCount})`,
                mobileLabel: `Top-Ups (${pendingTopupCount})`,
                icon: Wallet,
              },
            ]}
          />
        </div>
      )}

      <div key={isManager ? section : 'dishes'} className="animate-fade-in-up">
        {isManager && section === 'topups' ? (
          <ManagerTopupsSection
            token={token}
            onNotificationsChange={onNotificationsChange}
            onPendingCountChange={setPendingTopupCount}
          />
        ) : (
          <>
            {!isManager && (
              <Collapsible open={showForm}>
                <form
                  onSubmit={handleCreate}
                  className="mt-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:p-6"
                >
                  <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
                    <Plus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    Request a Special Dish
                  </h2>
                <div className="mt-4 space-y-3">
                  <div>
                    <p className="mb-1 text-xs font-medium text-stone-600">Request Type</p>
                    <GlassChips
                      ariaLabel="Special request type"
                      size="sm"
                      options={REQUEST_TYPE_CHIPS}
                      value={form.requestType}
                      onChange={(val) => setForm((p) => ({ ...p, requestType: val }))}
                    />
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-medium text-stone-600">Diet Preference</p>
                    <GlassChips
                      ariaLabel="Special request diet"
                      size="sm"
                      options={DIET_PILLS}
                      value={form.dietTag}
                      onChange={(val) => setForm((p) => ({ ...p, dietTag: val }))}
                    />
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="sr-dish" className="block text-xs font-medium text-stone-600">
                      Dish Name
                    </label>
                    <input
                      id="sr-dish"
                      type="text"
                      required
                      minLength={2}
                      placeholder="e.g. Khichdi & Kadhi"
                      value={form.dishName}
                      onChange={(e) => setForm((p) => ({ ...p, dishName: e.target.value }))}
                      className="mt-1 min-h-[44px] w-full rounded-2xl border border-stone-200/80 bg-white/80 px-3.5 text-sm backdrop-blur-md transition-colors duration-150 hover:border-stone-300"
                    />
                  </div>
                  <div>
                    <label htmlFor="sr-date" className="block text-xs font-medium text-stone-600">
                      Preferred Date
                    </label>
                    <input
                      id="sr-date"
                      type="date"
                      required
                      value={form.mealDate}
                      onChange={(e) => setForm((p) => ({ ...p, mealDate: e.target.value }))}
                      className="mt-1 min-h-[44px] w-full rounded-2xl border border-stone-200/80 bg-white/80 px-3.5 text-sm backdrop-blur-md transition-colors duration-150 hover:border-stone-300"
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <p className="text-xs font-medium text-stone-600">Meal Slot</p>
                  <GlassChips
                    ariaLabel="Preferred meal slot"
                    options={SLOT_CHIPS}
                    value={form.mealType}
                    onChange={(val) => setForm((p) => ({ ...p, mealType: val }))}
                    className="mt-1.5"
                  />
                </div>
                <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                  <input
                    aria-label="Special instructions"
                    type="text"
                    placeholder="Optional note (e.g. less spicy, no onion)"
                    value={form.notes}
                    onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                    className="min-h-[44px] flex-1 rounded-2xl border border-stone-200/80 bg-white/80 px-3.5 text-sm backdrop-blur-md transition-colors duration-150 hover:border-stone-300"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className={`min-h-[44px] shrink-0 px-6 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                  >
                    {submitting ? 'Sending...' : 'Submit Request'}
                  </button>
                </div>
              </form>
              </Collapsible>
            )}

            {loading ? (
              <ListCardsSkeleton count={2} />
            ) : requests.length === 0 ? (
              <div className="mt-5 rounded-2xl border border-stone-200 bg-white p-10 text-center">
                <ChefHat className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
                <p className="mt-2 text-sm text-stone-600">No special requests yet.</p>
              </div>
            ) : (
              <div className="mt-6 space-y-5">
                {requests.map((req) => (
                  <SpecialRequestCard
                    key={req.id}
                    req={req}
                    isManager={isManager}
                    walletBalance={walletBalance}
                    busy={busyId === req.id}
                    onPay={(id) =>
                      runAction(
                        id,
                        () => api.paySpecialRequest(token, id),
                        'Payment received — kitchen notified.',
                      )
                    }
                    onCancel={(id) =>
                      runAction(
                        id,
                        () => api.cancelSpecialRequest(token, id),
                        'Request cancelled.',
                      )
                    }
                    onDecide={(id, payload) =>
                      runAction(
                        id,
                        () => api.decideSpecialRequest(token, id, payload),
                        payload.decision === 'accept'
                          ? 'Approved and payment requested.'
                          : 'Declined with reason.',
                      )
                    }
                    onFulfill={(id, payload) =>
                      runAction(
                        id,
                        () => api.fulfillSpecialRequest(token, id, payload),
                        payload.action === 'not_prepared'
                          ? 'Refunded to student wallet.'
                          : payload.action === 'prepared'
                            ? 'Marked prepared — student notified.'
                            : 'Marked as preparing.',
                      )
                    }
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
