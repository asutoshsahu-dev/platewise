import { useCallback, useEffect, useState } from 'react';
import { ChefHat, Plus, Wallet } from 'lucide-react';
import { api } from '../api';
import { ManagerTopupsSection } from '../components/ManagerTopupsSection';
import { SpecialRequestCard } from '../components/SpecialRequestCard';
import { formatRupeesFromPaise } from '../format';

function tomorrowDateStr() {
  return new Date(Date.now() + 86400000).toISOString().slice(0, 10);
}

export function SpecialRequestsPage({ token, user, onNotificationsChange }) {
  const isManager = user.role === 'manager';
  const [section, setSection] = useState('dishes');
  const [requests, setRequests] = useState([]);
  const [walletBalance, setWalletBalance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [form, setForm] = useState({
    dishName: '',
    mealDate: tomorrowDateStr(),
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
      setNotice({ tone: 'rose', text: err.message || 'Failed to load special requests.' });
    } finally {
      setLoading(false);
    }
  }, [token, isManager]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (event) => {
    event.preventDefault();
    setNotice(null);
    setSubmitting(true);
    try {
      await api.createSpecialRequest(token, {
        dish_name: form.dishName.trim(),
        meal_date: form.mealDate,
        meal_type: form.mealType,
        notes: form.notes.trim() || null,
      });
      setForm((p) => ({ ...p, dishName: '', notes: '' }));
      setNotice({
        tone: 'emerald',
        text: 'Request sent to the mess manager. Once approved, pay from your wallet to start preparation.',
      });
      await loadData();
      onNotificationsChange?.();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not submit request.' });
    } finally {
      setSubmitting(false);
    }
  };

  const runAction = async (id, fn, successText) => {
    setNotice(null);
    setBusyId(id);
    try {
      await fn();
      setNotice({ tone: 'emerald', text: successText });
      await loadData();
      onNotificationsChange?.();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Action failed.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={`mx-auto px-4 py-6 ${isManager ? 'max-w-6xl sm:px-6' : 'max-w-3xl'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Special Meal Requests
          </h1>
          <p className="mt-0.5 text-sm text-stone-600">
            {isManager
              ? 'Approve requests with a price, track payments, prepare dishes, or refund with a reason.'
              : 'Request a custom dish. After manager approval, pay from your wallet — full automatic refund if not prepared.'}
          </p>
        </div>
        {!isManager && walletBalance != null && (
          <div className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-right shadow-xs">
            <p className="text-[11px] font-medium uppercase tracking-wider text-stone-500">
              Wallet Balance
            </p>
            <p className="text-lg font-bold tabular-nums text-stone-900">
              {formatRupeesFromPaise(walletBalance)}
            </p>
          </div>
        )}
      </div>

      {isManager && (
        <div
          role="tablist"
          aria-label="Requests and wallet top-up tabs"
          className="mt-4 flex flex-wrap gap-1.5 rounded-2xl border border-stone-200 bg-white p-1.5 shadow-xs"
        >
          {[
            { id: 'dishes', label: 'Special Dish Requests', icon: ChefHat },
            { id: 'topups', label: 'Wallet Top-Up Approvals', icon: Wallet },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(tab.id)}
                className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {isManager && section === 'topups' ? (
        <ManagerTopupsSection token={token} onNotificationsChange={onNotificationsChange} />
      ) : (
        <>
          {notice && (
        <p
          role={notice.tone === 'rose' ? 'alert' : 'status'}
          className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
            notice.tone === 'emerald'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {notice.text}
        </p>
      )}

      {!isManager && (
        <form
          onSubmit={handleCreate}
          className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
        >
          <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <Plus className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            Request a Special Dish
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-1">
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
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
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
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sr-type" className="block text-xs font-medium text-stone-600">
                Meal Slot
              </label>
              <select
                id="sr-type"
                value={form.mealType}
                onChange={(e) => setForm((p) => ({ ...p, mealType: e.target.value }))}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
              >
                <option value="breakfast">Breakfast</option>
                <option value="lunch">Lunch</option>
                <option value="snacks">Snacks</option>
                <option value="dinner">Dinner</option>
              </select>
            </div>
          </div>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input
              aria-label="Special instructions"
              type="text"
              placeholder="Optional dietary note (e.g. less spicy, no onion)"
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              className="min-h-[44px] flex-1 rounded-xl border border-stone-200 px-3 text-sm"
            />
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {submitting ? 'Sending...' : 'Submit Request'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="mt-6 space-y-4">
          <div className="h-36 animate-pulse rounded-2xl border border-stone-200 bg-white" />
        </div>
      ) : requests.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <ChefHat className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">No special meal requests yet.</p>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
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
                  'Payment received! Kitchen has been notified to prepare your meal.',
                )
              }
              onCancel={(id) =>
                runAction(id, () => api.cancelSpecialRequest(token, id), 'Request cancelled.')
              }
              onDecide={(id, payload) =>
                runAction(
                  id,
                  () => api.decideSpecialRequest(token, id, payload),
                  payload.decision === 'accept'
                    ? 'Request accepted and payment requested from student.'
                    : 'Request declined with reason sent to student.',
                )
              }
              onFulfill={(id, payload) =>
                runAction(
                  id,
                  () => api.fulfillSpecialRequest(token, id, payload),
                  payload.action === 'not_prepared'
                    ? 'Marked not prepared and full amount refunded to student wallet.'
                    : payload.action === 'prepared'
                      ? 'Marked prepared! Student has been notified.'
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
  );
}
