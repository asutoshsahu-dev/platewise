import { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Plus, RefreshCw, Ticket, Wallet as WalletIcon } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import { AddBalanceModal } from '../components/AddBalanceModal';
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import { GuestPassModal } from '../components/GuestPassModal';
import { PassCodeBadge } from '../components/PassCodeBadge';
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
  const cacheKey = userCacheKey(token, 'wallet-page-bundle');
  const initialBundle = readCacheData(cacheKey);
  const [wallet, setWallet] = useState(() => initialBundle?.wallet ?? null);
  const [passes, setPasses] = useState(() => initialBundle?.passes ?? []);
  const [meals, setMeals] = useState(() => initialBundle?.meals ?? []);
  const [topups, setTopups] = useState(() => initialBundle?.topups ?? []);
  const [loading, setLoading] = useState(() => initialBundle === undefined);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [cancellingId, setCancellingId] = useState(null);
  const [cancellingTopupId, setCancellingTopupId] = useState(null);
  const balanceFlash = useValueChangeFlash(wallet?.balance_paise);

  const loadData = useCallback(async (signal) => {
    setError('');
    try {
      const [walletData, passData, upcomingMeals, topupData] = await Promise.all([
        api.getWallet(token, { signal }),
        api.getGuestPasses(token, { signal }),
        api.getUpcomingMeals(token, { signal }),
        api.getWalletTopups(token, { signal }),
      ]);
      if (signal?.aborted) return;
      writeCache(cacheKey, {
        wallet: walletData,
        passes: passData,
        meals: upcomingMeals,
        topups: topupData,
      });
      setWallet(walletData);
      setPasses(passData);
      setMeals(upcomingMeals);
      setTopups(topupData);
      onBalanceChange?.(walletData.balance_paise);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setError(err.message || 'Failed to load wallet ledger.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, onBalanceChange, cacheKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleCreatePass = async (mealId, guestName, qty = 1) => {
    const count = Math.max(1, Math.min(3, Number(qty) || 1));
    let lastCreated = null;
    for (let i = 1; i <= count; i += 1) {
      const label = count > 1 ? `${guestName} (${i})` : guestName;
      lastCreated = await api.createGuestPass(token, mealId, label);
    }
    showToast({
      tone: 'emerald',
      text:
        count > 1
          ? `Issued ${count} guest passes for ${guestName}.`
          : `Guest pass issued for ${lastCreated.guest_name} (${lastCreated.pass_code}).`,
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
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Wallet &amp; Guest Passes
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Track your balance, top-ups, and guest meal passes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadData()}
          aria-label="Refresh wallet"
          className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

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
            onClick={() => loadData()}
            className={`mt-3 inline-flex min-h-[44px] items-center gap-2 px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : (
        <>
          <section className="relative mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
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
                  <WalletIcon className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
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
                  className={`inline-flex min-h-[42px] items-center gap-2 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Issue Guest Pass
                </button>
              </div>
            </div>
            {wallet.no_show_nudge && wallet.no_show_count_this_month > 0 && (
              <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
                {wallet.no_show_nudge}
              </p>
            )}
          </section>

          {topups.length > 0 && (
            <section className="mt-6">
              <h2 className="text-lg font-semibold text-stone-900">Top-Up Requests</h2>
              <div className="mt-3 space-y-2.5">
                {topups.map((t) => {
                  const meta = TOPUP_STATUS_META[t.status] || { label: t.status, tone: 'stone' };
                  return (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold tabular-nums text-stone-900">
                            {formatRupeesFromPaise(t.amount_paise)}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-xs font-semibold backdrop-blur-sm ${
                              meta.tone === 'emerald'
                                ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                                : meta.tone === 'rose'
                                  ? 'border-rose-500/25 bg-rose-500/12 text-rose-700'
                                  : meta.tone === 'amber'
                                    ? 'border-amber-500/25 bg-amber-500/12 text-amber-800'
                                    : 'border-stone-200/70 bg-stone-900/[0.04] text-stone-600'
                            }`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-stone-600">
                          {TOPUP_METHOD_LABELS[t.payment_method] || t.payment_method} ·{' '}
                          {formatTimestamp(t.created_at)}
                          {t.reference_note ? (
                            <span className="font-mono text-stone-700">
                              {' '}
                              · UTR: {t.reference_note}
                            </span>
                          ) : null}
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

          <section className="mt-8">
            <h2 className="text-lg font-semibold text-stone-900">Guest Passes</h2>
            {passes.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">
                <Ticket className="mx-auto h-7 w-7 text-stone-400" aria-hidden="true" />
                <p className="mt-2 leading-relaxed">No guest passes issued yet.</p>
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
                {passes.map((gp) => {
                  const meal = mealsById.get(gp.meal_id);
                  const canCancel = gp.status === 'active' && meal && !meal.is_locked;
                  return (
                    <article
                      key={gp.id}
                      className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-stone-900">{gp.guest_name}</p>
                          <p className="text-xs text-stone-600">
                            {meal
                              ? `${formatShortDate(meal.meal_date)} · ${formatMealType(meal.meal_type)}`
                              : `Meal #${gp.meal_id}`}
                          </p>
                          {gp.status !== 'active' && (
                            <p className="mt-2 font-mono text-xs text-stone-600">{gp.pass_code}</p>
                          )}
                        </div>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize backdrop-blur-sm ${
                            gp.status === 'active'
                              ? meal?.is_ended
                                ? 'border-stone-200/80 bg-stone-900/[0.05] text-stone-400'
                                : 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                              : gp.status === 'used'
                                ? 'border-stone-200/80 bg-stone-900/[0.05] text-stone-400'
                                : 'border-rose-500/25 bg-rose-500/12 text-rose-700'
                          }`}
                        >
                          {gp.status === 'active' && meal?.is_ended ? 'expired' : gp.status}
                        </span>
                      </div>

                      {gp.status === 'active' && (
                        <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-stone-100 bg-stone-50 p-3.5">
                          <div className="rounded-lg bg-white p-1 shadow-xs">
                            <QRCodeSVG
                              value={gp.pass_code}
                              size={132}
                              level="M"
                              includeMargin
                              fgColor="#1c1917"
                            />
                          </div>
                          <PassCodeBadge
                            code={gp.pass_code}
                            label="Guest Pass Code"
                            compact
                          />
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

          <section className="mt-8">
            <h2 className="text-lg font-semibold text-stone-900">Credit Ledger</h2>
            <div className="mt-4 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
              {wallet.transactions.length === 0 ? (
                <p className="p-6 text-center text-sm leading-relaxed text-stone-600">
                  No transactions yet. Skip a meal to earn credits.
                </p>
              ) : (
                <>
                  {/* Mobile Stacked Ledger Cards */}
                  <ul className="divide-y divide-stone-100 md:hidden">
                    {wallet.transactions.map((tx) => {
                      const meta = TX_LABELS[tx.tx_type] || {
                        label: tx.tx_type,
                        tone: tx.delta_paise >= 0 ? 'emerald' : 'rose',
                      };
                      return (
                        <li key={`m-${tx.id}`} className="flex items-start justify-between gap-3 px-4 py-3.5">
                          <div className="min-w-0 space-y-1">
                            <LedgerPill txType={tx.tx_type} meta={meta} />
                            {tx.note && (
                              <p className="text-xs leading-relaxed text-stone-600">{tx.note}</p>
                            )}
                            <p className="text-[11px] tabular-nums text-stone-400">
                              {formatTimestamp(tx.created_at)}
                              {tx.actor_label ? ` · ${tx.actor_label}` : ''}
                            </p>
                            {tx.previous_balance_paise != null && tx.new_balance_paise != null && (
                              <p className="text-[11px] tabular-nums text-stone-500">
                                Bal: {formatRupeesFromPaise(tx.previous_balance_paise)} →{' '}
                                {formatRupeesFromPaise(tx.new_balance_paise)}
                              </p>
                            )}
                          </div>
                          <span
                            className={`shrink-0 whitespace-nowrap text-sm font-bold tabular-nums ${
                              tx.delta_paise >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatRupeesFromPaise(tx.delta_paise, { showSign: true })}
                          </span>
                        </li>
                      );
                    })}
                  </ul>

                  {/* Desktop Ledger Table */}
                  <div className="hidden overflow-x-auto md:block">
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
                            <tr key={tx.id}>
                              <td className="px-4 py-3">
                                <LedgerPill txType={tx.tx_type} meta={meta} />
                                {tx.note && (
                                  <p className="mt-1 text-xs text-stone-500">{tx.note}</p>
                                )}
                                {(tx.actor_label || (tx.previous_balance_paise != null && tx.new_balance_paise != null)) && (
                                  <p className="mt-0.5 text-[11px] tabular-nums text-stone-400">
                                    {tx.actor_label || 'System'}
                                    {tx.previous_balance_paise != null && tx.new_balance_paise != null
                                      ? ` · ${formatRupeesFromPaise(tx.previous_balance_paise)} → ${formatRupeesFromPaise(tx.new_balance_paise)}`
                                      : ''}
                                  </p>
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
                </>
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
          currentBalancePaise={wallet.balance_paise}
          onClose={() => setShowTopupModal(false)}
          onRequestTopup={handleRequestTopup}
        />
      )}
    </div>
  );
}
