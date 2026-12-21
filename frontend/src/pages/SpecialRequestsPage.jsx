import { useCallback, useEffect, useState } from 'react';
import { ChefHat, Plus, Wallet } from 'lucide-react';
import { api } from '../api';
import {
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

export function SpecialRequestsPage({ token, user, onNotificationsChange }) {
  const { showToast } = useToast();
  const isManager = user.role === 'manager';
  const [section, setSection] = useState('dishes');
  const [requests, setRequests] = useState([]);
  const [walletBalance, setWalletBalance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const balanceFlash = useValueChangeFlash(walletBalance);
  const [form, setForm] = useState({
    dishName: '',
    mealDate: getIstDateStr(1),
    mealType: 'snacks',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const reqList = await api.getSpecialRequests(token);
      setRequests(reqList);
      if (!isManager) {
        const wallet = await api.getWallet(token);
        setWalletBalance(wallet.balance_paise);
      }
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Failed to load requests.' });
    } finally {
      setLoading(false);
    }
  }, [token, isManager, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      await api.createSpecialRequest(token, {
        dish_name: form.dishName.trim(),
        meal_date: form.mealDate,
        meal_type: form.mealType,
        notes: form.notes.trim() || null,
      });
      setForm((p) => ({ ...p, dishName: '', notes: '' }));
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

  return (
    <div
      className={`mx-auto px-4 py-8 pb-24 xl:pb-12 ${isManager ? 'max-w-6xl sm:px-6' : 'max-w-4xl'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Special Meal Requests
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
            Request off-menu dishes. Auto-refunded if unserved.
          </p>
        </div>

        {!isManager && walletBalance != null && (
          <span className="relative inline-flex min-h-[40px] shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-full border border-stone-200/80 bg-white/80 px-4 text-sm font-bold tabular-nums text-stone-900 backdrop-blur-md transition-colors duration-200 hover:border-emerald-500/35 hover:bg-emerald-500/12 hover:text-emerald-800">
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
            <Wallet className="relative h-4 w-4 text-stone-500" aria-hidden="true" />
            <span className="relative">Wallet · {formatRupeesFromPaise(walletBalance)}</span>
          </span>
        )}
      </div>

      {isManager && (
        <div className="mt-5">
          <GlassSegmented
            ariaLabel="Requests and wallet top-up tabs"
            value={section}
            onChange={setSection}
            options={[
              { value: 'dishes', label: 'Special Dishes', icon: ChefHat },
              { value: 'topups', label: 'Top-Up Approvals', icon: Wallet },
            ]}
          />
        </div>
      )}

      <div key={isManager ? section : 'dishes'} className="animate-fade-in-up">
        {isManager && section === 'topups' ? (
          <ManagerTopupsSection token={token} onNotificationsChange={onNotificationsChange} />
        ) : (
          <>
            {!isManager && (
              <form
                onSubmit={handleCreate}
                className="mt-6 rounded-2xl border border-stone-200 bg-white p-6 shadow-xs transition-colors duration-200 hover:border-stone-300"
              >
                <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
                  <Plus className="h-4 w-4 text-stone-500" aria-hidden="true" />
                  Request a Special Dish
                </h2>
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
