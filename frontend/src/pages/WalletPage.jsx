import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Plus, RefreshCw, Ticket, Wallet as WalletIcon } from 'lucide-react';
import { api } from '../api';
import { AddBalanceModal } from '../components/AddBalanceModal';
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import { GuestPassModal } from '../components/GuestPassModal';
import { WalletSkeleton } from '../components/Skeletons';
import { LedgerPill } from '../components/StatusPill';
import { useToast } from '../context/ToastContext';
import {
  TOPUP_METHOD_LABELS,
  TOPUP_STATUS_META,
  TX_LABELS,
  formatMealType,
  formatRupeesFromPaise,
  formatShortDate,
  formatTimestamp,
} from '../format';
import { useValueChangeFlash } from '../hooks/useValueChangeFlash';

export function WalletPage({ token, user, onBalanceChange, onNotificationsChange }) {
  const { showToast } = useToast();
  const [wallet, setWallet] = useState(null);
  const [passes, setPasses] = useState([]);
  const [meals, setMeals] = useState([]);
  const [topups, setTopups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [cancellingId, setCancellingId] = useState(null);
  const [cancellingTopupId, setCancellingTopupId] = useState(null);
  const balanceFlash = useValueChangeFlash(wallet?.balance_paise);

  const loadData = useCallback(async () => {
    setError('');
    try {
      const [walletData, passData, upcomingMeals, topupData] = await Promise.all([
        api.getWallet(token),
        api.getGuestPasses(token),
        api.getUpcomingMeals(token),
        api.getWalletTopups(token),
      ]);
      setWallet(walletData);
      setPasses(passData);
      setMeals(upcomingMeals);
      setTopups(topupData);
      onBalanceChange?.(walletData.balance_paise);
    } catch (err) {
      setError(err.message || 'Failed to load wallet ledger.');
    } finally {
      setLoading(false);
    }
  }, [token, onBalanceChange]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreatePass = async (mealId, guestName) => {
    const created = await api.createGuestPass(token, mealId, guestName);
    showToast({
      tone: 'emerald',
      text: `Guest pass issued for ${created.guest_name} (${created.pass_code}).`,
    });
    await loadData();
  };

  const handleCancelPass = async (passId) => {
    setCancellingId(passId);
    try {
      const res = await api.cancelGuestPass(token, passId);
      showToast({
        tone: 'emerald',
        text: `Guest pass cancelled. ${formatRupeesFromPaise(res.refunded_paise, { showSign: true })} refunded.`,
      });
      await loadData();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not cancel guest pass.' });
    } finally {
      setCancellingId(null);
    }
  };

  const handleRequestTopup = async (payload) => {
    const res = await api.createWalletTopup(token, payload);
    showToast({
      tone: 'emerald',
      text: `Top-up request for ${formatRupeesFromPaise(res.amount_paise)} sent to mess manager for verification.`,
    });
    await loadData();
    onNotificationsChange?.();
  };

  const handleDemoInstantTopup = async (amountPaise) => {
    const res = await api.demoInstantTopup(token, amountPaise);
    showToast({
      tone: 'emerald',
      text: `Demo sandbox credited ${formatRupeesFromPaise(res.amount_paise, { showSign: true })}. New balance: ${formatRupeesFromPaise(res.balance_paise)}.`,
    });
    await loadData();
    onNotificationsChange?.();
  };

  const handleCancelTopup = async (topupId) => {
    setCancellingTopupId(topupId);
    try {
      await api.cancelWalletTopup(token, topupId);
      showToast({ tone: 'stone', text: 'Top-up request cancelled.' });
      await loadData();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not cancel top-up request.' });
    } finally {
      setCancellingTopupId(null);
    }
  };

  const mealsById = new Map(meals.map((m) => [m.id, m]));

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 pb-24 xl:pb-10">
      <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
        Wallet &amp; Guest Passes
      </h1>
      <p className="mt-0.5 text-sm text-stone-600">
        Track credits, top-ups, and guest meal passes.
      </p>

      {loading ? (
        <WalletSkeleton />
      ) : error ? (
        <div
          role="alert"
          className="animate-fade-in-up mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center"
        >
          <p className="text-sm font-medium text-rose-700">{error}</p>
          <button
            type="button"
            onClick={loadData}
            className={`mt-3 inline-flex min-h-[44px] items-center gap-2 px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : (
        <>
          <section className="relative mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white p-6 shadow-xs transition-colors duration-200 hover:border-emerald-500/30">
            {balanceFlash.direction && (
              <div
                key={balanceFlash.key}
                aria-hidden="true"
                className={`pw-flash-ring absolute inset-0 rounded-2xl border-2 ${
                  balanceFlash.direction === 'up'
                    ? 'pw-flash-up border-emerald-500/60 bg-emerald-500/10'
                    : 'pw-flash-down border-rose-500/60 bg-rose-500/10'
                }`}
              />
            )}
            <div className="relative flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-stone-500">
                  <WalletIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  Current Credit Balance
                </p>
                <p
                  className={`pw-heading mt-1 text-4xl font-extrabold tabular-nums transition-colors duration-300 ${
                    balanceFlash.direction === 'up'
                      ? 'text-emerald-700'
                      : balanceFlash.direction === 'down'
                        ? 'text-rose-700'
                        : 'text-stone-900'
                  }`}
                >
                  {formatRupeesFromPaise(wallet.balance_paise)}
                </p>
                <p className="mt-1 text-sm text-stone-600">
                  <span className="font-semibold tabular-nums text-stone-900">
                    {wallet.skipped_meals_this_month}
                  </span>{' '}
                  {wallet.skipped_meals_this_month === 1 ? 'meal' : 'meals'} skipped this month
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowTopupModal(true)}
                  className={`inline-flex min-h-[42px] items-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Balance
                </button>
                <button
                  type="button"
                  onClick={() => setShowModal(true)}
                  className={`inline-flex min-h-[42px] items-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Issue Guest Pass
                </button>
              </div>
            </div>
          </section>

          {topups.length > 0 && (
            <section className="mt-6">
              <h2 className="text-lg font-semibold text-stone-900">Top-Up Requests</h2>
              <div className="mt-3 space-y-2.5">
                {topups.map((t) => {
                  const meta = TOPUP_STATUS_META[t.status] || { label: t.status, tone: 'stone' };
                  const hoverBadgeClass =
                    meta.tone === 'emerald'
                      ? 'group-hover:border-emerald-500/25 group-hover:bg-emerald-500/15 group-hover:text-emerald-800'
                      : meta.tone === 'rose'
                        ? 'group-hover:border-rose-500/25 group-hover:bg-rose-500/12 group-hover:text-rose-700'
                        : meta.tone === 'amber'
                          ? 'group-hover:border-amber-500/25 group-hover:bg-amber-500/12 group-hover:text-amber-800'
                          : '';
                  return (
                    <div
                      key={t.id}
                      className="group flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs transition-colors duration-200 hover:border-stone-300"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold tabular-nums text-stone-900">
                            {formatRupeesFromPaise(t.amount_paise)}
                          </span>
                          <span
                            className={`rounded-full border border-stone-200/80 bg-stone-900/[0.04] px-2 py-0.5 text-xs font-medium text-stone-700 transition-colors duration-200 ${hoverBadgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-stone-600">
                          {TOPUP_METHOD_LABELS[t.payment_method] || t.payment_method} ·{' '}
                          {formatTimestamp(t.created_at)}
                          {t.reference_note ? ` · ${t.reference_note}` : ''}
                        </p>
                        {t.rejection_reason && (
                          <p className="mt-1 text-xs text-rose-700">Reason: {t.rejection_reason}</p>
                        )}
                      </div>
                      {t.status === 'pending' && (
                        <button
                          type="button"
                          disabled={cancellingTopupId === t.id}
                          onClick={() => handleCancelTopup(t.id)}
                          className={`min-h-[36px] px-3.5 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="mt-6">
            <h2 className="text-lg font-semibold text-stone-900">Guest Passes</h2>
            {passes.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">
                <Ticket className="mx-auto h-7 w-7 text-stone-400" aria-hidden="true" />
                <p className="mt-2">
                  No guest passes issued yet. Spend rebate credits to invite a friend.
                </p>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {passes.map((gp) => {
                  const meal = mealsById.get(gp.meal_id);
                  const canCancel = gp.status === 'active' && meal && !meal.is_locked;
                  return (
                    <article
                      key={gp.id}
                      className="group flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-xs transition-colors duration-200 hover:border-stone-300"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-stone-900">{gp.guest_name}</p>
                          <p className="text-xs text-stone-600">
                            {meal
                              ? `${formatShortDate(meal.meal_date)} · ${formatMealType(meal.meal_type)}`
                              : `Meal #${gp.meal_id}`}
                          </p>
                          <p className="mt-2 font-mono text-xs text-stone-600">{gp.pass_code}</p>
                        </div>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize backdrop-blur-sm transition-colors duration-200 ${
                            gp.status === 'active'
                              ? meal?.is_ended
                                ? 'border-stone-200/80 bg-stone-900/[0.05] text-stone-400'
                                : 'border-stone-200/80 bg-stone-900/[0.04] text-stone-700 group-hover:border-emerald-500/25 group-hover:bg-emerald-500/15 group-hover:text-emerald-800'
                              : gp.status === 'used'
                                ? 'border-stone-200/80 bg-stone-900/[0.05] text-stone-400'
                                : 'border-stone-200/80 bg-stone-900/[0.04] text-stone-600 group-hover:border-rose-500/25 group-hover:bg-rose-500/12 group-hover:text-rose-700'
                          }`}
                        >
                          {gp.status === 'active' && meal?.is_ended ? 'expired' : gp.status}
                        </span>
                      </div>

                      {gp.status === 'active' && (
                        <div className="mt-4 flex justify-center rounded-xl border border-stone-100 bg-stone-50 p-3">
                          <QRCodeSVG value={gp.pass_code} size={112} level="M" fgColor="#1c1917" />
                        </div>
                      )}

                      {canCancel && (
                        <button
                          type="button"
                          disabled={cancellingId === gp.id}
                          onClick={() => handleCancelPass(gp.id)}
                          className={`mt-3 min-h-[42px] w-full text-sm font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                        >
                          {cancellingId === gp.id ? 'Cancelling...' : 'Cancel & Refund'}
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className="mt-6">
            <h2 className="text-lg font-semibold text-stone-900">Credit Ledger</h2>
            <div className="mt-3 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
              {wallet.transactions.length === 0 ? (
                <p className="p-6 text-center text-sm text-stone-600">
                  No ledger transactions yet. Skip an upcoming meal to earn your first credit.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-stone-200 bg-stone-50 text-xs font-medium uppercase tracking-wider text-stone-500">
                      <tr>
                        <th className="px-4 py-3">Transaction</th>
                        <th className="px-4 py-3">Timestamp</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {wallet.transactions.map((tx) => {
                        const meta = TX_LABELS[tx.tx_type] || {
                          label: tx.tx_type,
                          tone: tx.delta_paise >= 0 ? 'emerald' : 'rose',
                        };
                        return (
                          <tr
                            key={tx.id}
                            className="transition-colors duration-150 hover:bg-stone-50/80"
                          >
                            <td className="px-4 py-3">
                              <LedgerPill txType={tx.tx_type} meta={meta} />
                              {tx.note && (
                                <p className="mt-1 text-xs text-stone-500">{tx.note}</p>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums text-stone-600">
                              {formatTimestamp(tx.created_at)}
                            </td>
                            <td
                              className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${
                                tx.delta_paise >= 0 ? 'text-emerald-800' : 'text-rose-700'
                              }`}
                            >
                              {formatRupeesFromPaise(tx.delta_paise, { showSign: true })}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {showModal && wallet && (
        <GuestPassModal
          meals={meals}
          balancePaise={wallet.balance_paise}
          onClose={() => setShowModal(false)}
          onSubmit={handleCreatePass}
        />
      )}
      {showTopupModal && wallet && (
        <AddBalanceModal
          isDemo={Boolean(user?.is_demo)}
          currentBalancePaise={wallet.balance_paise}
          onClose={() => setShowTopupModal(false)}
          onRequestTopup={handleRequestTopup}
          onDemoInstantTopup={handleDemoInstantTopup}
        />
      )}
    </div>
  );
}
