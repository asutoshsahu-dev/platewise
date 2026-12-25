import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Copy,
  History,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  Share2,
  Snowflake,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  SEMANTIC_EXPIRED_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import { ModalShell } from '../components/ModalShell';
import { PassCodeBadge } from '../components/PassCodeBadge';
import { ListCardsSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import { useValueChangeFlash } from '../hooks/useValueChangeFlash';
import {
  CANTEEN_PASS_STATUS_META,
  CANTEEN_TX_LABELS,
  formatCountdown,
  formatRupeesFromPaise,
  formatRupeesWhole,
  formatTimestamp,
  rupeesStringToPaise,
} from '../format';

const QUICK_TOPUP_PAISE = [10000, 20000, 50000, 100000];
const EXPIRY_CHIPS = [
  { value: '30', label: '30 min', tone: 'emerald' },
  { value: '60', label: '1 hour', tone: 'emerald' },
  { value: '240', label: '4 hours', tone: 'amber' },
  { value: '1440', label: '24 hours', tone: 'amber' },
];

function passStatusToneClasses(tone) {
  if (tone === 'emerald') return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800';
  if (tone === 'amber') return 'border-amber-500/25 bg-amber-500/12 text-amber-800';
  return 'border-rose-500/25 bg-rose-500/12 text-rose-700';
}

export function DayScholarDashboard({
  token,
  activeTab,
  onSelectTab,
  onNotificationsChange,
  onBalanceChange,
}) {
  const { showToast } = useToast();
  const cacheKey = userCacheKey(token, 'day-scholar-bundle');
  const initialBundle = readCacheData(cacheKey);
  const [pass, setPass] = useState(() => initialBundle?.pass ?? null);
  const [topups, setTopups] = useState(() => initialBundle?.topups ?? []);
  const [monthlyBills, setMonthlyBills] = useState(() => initialBundle?.monthlyBills ?? []);
  const [loading, setLoading] = useState(() => initialBundle === undefined);
  const [busy, setBusy] = useState('');
  const [customTopup, setCustomTopup] = useState('');
  const [topupStep, setTopupStep] = useState(1);
  const [topupAmountPaise, setTopupAmountPaise] = useState(null);
  const [utrInput, setUtrInput] = useState('');
  const [receiptFileName, setReceiptFileName] = useState('');
  const [topupError, setTopupError] = useState('');
  const [confirmAction, setConfirmAction] = useState(null); // 'freeze' | 'rotate' | null
  const [shareLabel, setShareLabel] = useState('');
  const [shareLimit, setShareLimit] = useState('100');
  const [shareMinutes, setShareMinutes] = useState('60');
  const [singleUse, setSingleUse] = useState(true);
  const [shareError, setShareError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const balanceFlash = useValueChangeFlash(pass?.balance_paise);

  const loadPass = useCallback(async (signal) => {
    try {
      const [data, topupRows, billResp] = await Promise.all([
        api.getCanteenPass(token, { signal }),
        api.getWalletTopups(token, { signal }).catch(() => []),
        api.getCanteenMonthlyBills(token, { signal }).catch(() => null),
      ]);
      if (signal?.aborted) return;
      const nextTopups = Array.isArray(topupRows) ? topupRows : [];
      const nextBills = Array.isArray(billResp?.bills) ? billResp.bills : [];
      writeCache(cacheKey, { pass: data, topups: nextTopups, monthlyBills: nextBills });
      setPass(data);
      setTopups(nextTopups);
      setMonthlyBills(nextBills);
      onBalanceChange?.(data.balance_paise, data.pass_status);
      setNowMs(Date.now());
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      showToast({ tone: 'rose', text: err.message || 'Could not load Canteen QR Pass.' });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, showToast, onBalanceChange, cacheKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadPass(controller.signal);
    return () => controller.abort();
  }, [loadPass]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') setNowMs(Date.now());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const copyText = async (key, text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast({ tone: 'emerald', text: `${label} copied.` });
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      showToast({ tone: 'amber', text: 'Could not copy automatically — select text manually.' });
    }
  };

  const advanceToTopupStep2 = (amountPaise) => {
    setTopupError('');
    if (!amountPaise || amountPaise < 1000 || amountPaise > 500000) {
      setTopupError('Enter an amount between ₹10 and ₹5,000.');
      return;
    }
    setTopupAmountPaise(amountPaise);
    setTopupStep(2);
  };

  const handleSubmitTopupRequest = async (event) => {
    event.preventDefault();
    setTopupError('');
    const cleanedUtr = utrInput.trim();
    if (!topupAmountPaise || topupAmountPaise < 1000 || topupAmountPaise > 500000) {
      setTopupError('Enter an amount between ₹10 and ₹5,000.');
      setTopupStep(1);
      return;
    }
    if (cleanedUtr.length < 6) {
      setTopupError('Enter your UPI Reference / UTR (at least 6 characters).');
      return;
    }
    const refNote = receiptFileName
      ? `${cleanedUtr} · Receipt: ${receiptFileName}`.slice(0, 160)
      : cleanedUtr.slice(0, 160);
    setBusy('topup-submit');
    try {
      await api.createWalletTopup(token, {
        amount_paise: topupAmountPaise,
        payment_method: 'upi',
        reference_note: refNote,
      });
      setCustomTopup('');
      setTopupAmountPaise(null);
      setUtrInput('');
      setReceiptFileName('');
      setTopupStep(1);
      showToast({
        tone: 'emerald',
        text: `Top-up request for ${formatRupeesWhole(topupAmountPaise)} sent for approval.`,
      });
      await loadPass();
      onNotificationsChange?.();
    } catch (err) {
      setTopupError(err.message || 'Could not submit top-up request.');
    } finally {
      setBusy('');
    }
  };

  const handleCancelTopup = async (topupId) => {
    setBusy(`cancel-topup-${topupId}`);
    try {
      await api.cancelWalletTopup(token, topupId);
      showToast({ tone: 'stone', text: 'Top-up request cancelled.' });
      await loadPass();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not cancel top-up request.' });
    } finally {
      setBusy('');
    }
  };

  const handleToggleFreeze = async () => {
    if (!pass) return;
    setBusy('freeze');
    try {
      const nextFrozen = !pass.is_frozen;
      const updated = await api.freezeCanteenPass(token, nextFrozen);
      setPass(updated);
      onBalanceChange?.(updated.balance_paise, updated.pass_status);
      setConfirmAction(null);
      showToast({
        tone: nextFrozen ? 'amber' : 'emerald',
        text: nextFrozen ? 'Canteen Pass frozen. Scans blocked.' : 'Canteen Pass reactivated.',
      });
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not update freeze status.' });
    } finally {
      setBusy('');
    }
  };

  const handleRotateQr = async () => {
    setBusy('rotate');
    try {
      const updated = await api.rotateCanteenQr(token);
      setPass(updated);
      setConfirmAction(null);
      showToast({ tone: 'emerald', text: 'New QR issued. Previous screenshot invalidated.' });
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not rotate QR.' });
    } finally {
      setBusy('');
    }
  };

  const handleCreateShare = async (event) => {
    event.preventDefault();
    setShareError('');
    const limitPaise = rupeesStringToPaise(shareLimit);
    if (!limitPaise || limitPaise < 100 || limitPaise > 500000) {
      setShareError('Enter a spending limit between ₹1 and ₹5,000.');
      return;
    }
    if (pass && limitPaise > pass.balance_paise) {
      setShareError('Limit exceeds your available Canteen Pass balance.');
      return;
    }
    setBusy('share');
    try {
      await api.createCanteenShare(token, {
        max_amount_paise: limitPaise,
        expires_in_minutes: Number(shareMinutes),
        single_use: singleUse,
        recipient_label: shareLabel.trim() || null,
      });
      setShareLabel('');
      showToast({ tone: 'emerald', text: 'Shared Canteen QR Pass created.' });
      await loadPass();
    } catch (err) {
      setShareError(err.message || 'Could not create shared pass.');
    } finally {
      setBusy('');
    }
  };

  const handleRevoke = async (shareId) => {
    setBusy(`revoke-${shareId}`);
    try {
      await api.revokeCanteenShare(token, shareId);
      showToast({ tone: 'amber', text: 'Shared pass revoked immediately.' });
      await loadPass();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not revoke shared pass.' });
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <ListCardsSkeleton count={3} />
      </div>
    );
  }

  if (!pass) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 text-center">
        <p className="text-sm text-stone-600">Could not load your Canteen QR Pass.</p>
        <button
          type="button"
          onClick={() => loadPass()}
          className={`mt-3 min-h-[40px] px-4 text-sm font-medium ${GLASS_NEUTRAL_BTN_CLS}`}
        >
          Retry
        </button>
      </div>
    );
  }

  const statusMeta = CANTEEN_PASS_STATUS_META[pass.pass_status] || CANTEEN_PASS_STATUS_META.active;
  const activeShares = pass.shared_passes.filter((sp) => sp.status === 'active');

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            {activeTab === 'share'
              ? 'Share Canteen Pass'
              : activeTab === 'transactions'
                ? 'Canteen Transactions'
                : 'Canteen QR Pass'}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
            {activeTab === 'share'
              ? 'Create time-limited passes with spending caps.'
              : activeTab === 'transactions'
                ? 'Ledger of top-ups, scans, and shared passes.'
                : 'Scan at the canteen counter to pay.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`relative inline-flex items-center gap-1.5 overflow-hidden rounded-full border px-3 py-1.5 text-xs font-semibold tabular-nums backdrop-blur-sm ${passStatusToneClasses(
              statusMeta.tone,
            )}`}
          >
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
            <span className="relative">Wallet · {formatRupeesFromPaise(pass.balance_paise)}</span>
          </span>
          <button
            type="button"
            onClick={() => loadPass()}
            aria-label="Refresh canteen pass"
            className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div key={activeTab} className="animate-fade-in-up">
      {activeTab === 'pass' && (
        <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Active Scannable QR Card */}
          <section className="relative flex flex-col items-center overflow-hidden rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-xs">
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
            <div className="flex w-full items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-stone-500">
                {pass.student_id || `DS-${pass.user_id}`}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${passStatusToneClasses(
                  statusMeta.tone,
                )}`}
              >
                {pass.is_frozen && <Lock className="h-3 w-3" aria-hidden="true" />}
                {statusMeta.label}
              </span>
            </div>

            <div className="relative mt-5">
              <div
                key={pass.qr_version}
                className={`animate-fade-in-up rounded-2xl border p-2.5 transition-opacity duration-200 ${
                  pass.is_frozen || pass.balance_paise <= 0
                    ? 'border-rose-200 bg-stone-100'
                    : 'border-stone-200 bg-white shadow-xs ring-1 ring-inset ring-emerald-500/15'
                }`}
              >
                <div
                  className={
                    pass.is_frozen || pass.balance_paise <= 0
                      ? 'opacity-30 grayscale'
                      : ''
                  }
                >
                  <QRCodeSVG
                    value={pass.pass_code || pass.qr_token}
                    size={208}
                    level="M"
                    includeMargin
                    fgColor="#1c1917"
                  />
                </div>
              </div>
              {(pass.is_frozen || pass.balance_paise <= 0) && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    {pass.is_frozen ? 'Pass Frozen' : 'Add Balance to Scan'}
                  </span>
                </div>
              )}
            </div>
            <p className="mt-2 text-[11px] font-medium text-stone-500">
              Accepted at College Canteen
            </p>

            {pass.pass_code && (
              <PassCodeBadge
                code={pass.pass_code}
                label="One-Time 4-Digit Code"
                hint="Auto-changes after every scan or Rotate QR — never repeats."
                muted={pass.is_frozen || pass.balance_paise <= 0}
                className="mt-4"
              />
            )}

            <p className="mt-4 text-2xl font-bold tabular-nums text-stone-900">
              {formatRupeesFromPaise(pass.balance_paise)}
            </p>
            <p className="mt-0.5 text-xs font-medium text-stone-500">
              {pass.name} · Day Scholar
            </p>

            {activeShares.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectTab?.('share')}
                className="pw-press mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-3 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20"
              >
                <Share2 className="h-3 w-3" aria-hidden="true" />
                {activeShares.length} {activeShares.length === 1 ? 'Shared Pass' : 'Shared Passes'} active
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            )}

            <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-center">
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() => (pass.is_frozen ? handleToggleFreeze() : setConfirmAction('freeze'))}
                className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 px-4 text-xs font-semibold ${
                  pass.is_frozen ? SEMANTIC_GREEN_BTN_CLS : SEMANTIC_RED_BTN_CLS
                }`}
              >
                {pass.is_frozen ? (
                  <>
                    <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                    Unfreeze Pass
                  </>
                ) : (
                  <>
                    <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
                    Freeze Pass
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() => setConfirmAction('rotate')}
                className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                Rotate QR
              </button>
            </div>
          </section>

          {/* 2-Step UPI Add Balance / Top-Up */}
          <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
                <Plus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                Add Balance (Top-Up)
              </h2>
              <span className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 text-[11px] font-semibold text-stone-600">
                Step {topupStep} of 2
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
              Pay via UPI and submit your reference — balance updates once approved.
            </p>

            {topupStep === 1 ? (
              <>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  {QUICK_TOPUP_PAISE.map((amt) => {
                    const rupeesStr = String(Math.round(amt / 100));
                    const isSelected = customTopup === rupeesStr;
                    return (
                      <button
                        key={amt}
                        type="button"
                        disabled={busy !== ''}
                        onClick={() => {
                          setCustomTopup(rupeesStr);
                          setTopupError('');
                        }}
                        className={`min-h-[44px] text-sm font-semibold tabular-nums transition-colors ${
                          isSelected
                            ? 'pw-press rounded-full border border-emerald-600 bg-emerald-600 text-white shadow-xs'
                            : SEMANTIC_GREEN_BTN_CLS
                        }`}
                      >
                        + {formatRupeesWhole(amt)}
                      </button>
                    );
                  })}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    advanceToTopupStep2(rupeesStringToPaise(customTopup));
                  }}
                  className="mt-4 space-y-2.5 border-t border-stone-100 pt-4"
                >
                  <label htmlFor="ds-custom-topup" className="block text-xs font-medium text-stone-600">
                    Custom Amount (₹10 – ₹5,000)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="ds-custom-topup"
                      type="number"
                      min="10"
                      max="5000"
                      step="1"
                      value={customTopup}
                      onChange={(e) => {
                        setCustomTopup(e.target.value);
                        setTopupError('');
                      }}
                      placeholder="e.g. 250"
                      className="min-h-[42px] flex-1 rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900"
                    />
                    <button
                      type="submit"
                      disabled={busy !== '' || !customTopup}
                      className={`inline-flex min-h-[42px] items-center gap-1.5 px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                    >
                      Continue
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  {topupError && (
                    <p role="alert" className="animate-fade-in-up text-xs font-medium text-rose-700">
                      {topupError}
                    </p>
                  )}
                </form>
              </>
            ) : (
              <form onSubmit={handleSubmitTopupRequest} className="animate-fade-in-up mt-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.08] px-4 py-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                      Pay via UPI
                    </p>
                    <p className="pw-heading text-xl font-extrabold tabular-nums text-stone-900">
                      {formatRupeesWhole(topupAmountPaise)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-stone-600">
                      UPI ID: <strong className="font-mono text-stone-800">platewise.canteen@upi</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTopupStep(1);
                      setTopupError('');
                    }}
                    className={`inline-flex min-h-[34px] items-center gap-1 px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Change
                  </button>
                </div>

                <div>
                  <label htmlFor="ds-topup-utr" className="block text-xs font-semibold text-stone-700">
                    UPI Reference / UTR <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="ds-topup-utr"
                    type="text"
                    required
                    minLength={6}
                    maxLength={120}
                    value={utrInput}
                    onChange={(e) => {
                      setUtrInput(e.target.value);
                      setTopupError('');
                    }}
                    placeholder="e.g. 435612349876"
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 font-mono text-sm text-stone-900"
                  />
                </div>

                <div>
                  <label htmlFor="ds-topup-receipt" className="block text-xs font-medium text-stone-600">
                    Payment Receipt Screenshot (optional — filename only in demo)
                  </label>
                  <label
                    htmlFor="ds-topup-receipt"
                    className="mt-1 flex min-h-[40px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-xs text-stone-600 hover:border-emerald-400 hover:bg-emerald-50/40"
                  >
                    <span className="flex min-w-0 items-center gap-2 truncate">
                      <Upload className="h-3.5 w-3.5 shrink-0 text-stone-500" aria-hidden="true" />
                      <span className="truncate">
                        {receiptFileName || 'Attach screenshot (PNG / JPG)'}
                      </span>
                    </span>
                    {receiptFileName && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setReceiptFileName('');
                        }}
                        className="rounded-full p-0.5 text-stone-400 hover:bg-stone-200 hover:text-stone-700"
                        aria-label="Remove screenshot"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </label>
                  <input
                    id="ds-topup-receipt"
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      setReceiptFileName(file ? file.name : '');
                    }}
                  />
                </div>

                {topupError && (
                  <p role="alert" className="animate-fade-in-up text-xs font-medium text-rose-700">
                    {topupError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy !== ''}
                    onClick={() => {
                      setTopupStep(1);
                      setTopupError('');
                    }}
                    className={`min-h-[42px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={busy !== ''}
                    className={`min-h-[42px] flex-1 px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                  >
                    {busy === 'topup-submit' ? 'Submitting...' : 'Submit for Approval'}
                  </button>
                </div>
              </form>
            )}

            {topups.some((t) => t.status === 'pending') && (
              <div className="mt-4 space-y-2">
                {topups
                  .filter((t) => t.status === 'pending')
                  .slice(0, 3)
                  .map((t) => (
                    <div
                      key={t.id}
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/[0.09] px-3.5 py-2.5 text-xs text-amber-950"
                    >
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 font-semibold">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                          Pending Top-Up ·{' '}
                          <span className="tabular-nums">{formatRupeesWhole(t.amount_paise)}</span>
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-amber-900/80">
                          {t.reference_note ? `UTR: ${t.reference_note} · ` : ''}
                          Awaiting manager approval
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy === `cancel-topup-${t.id}`}
                        onClick={() => handleCancelTopup(t.id)}
                        className={`min-h-[30px] px-2.5 text-[11px] font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
              </div>
            )}

            <div className="mt-5 rounded-xl border border-stone-200/80 bg-stone-50 p-3.5 text-xs text-stone-600">
              <p className="font-semibold text-stone-800">Pass Status Guide</p>
              <ul className="mt-1.5 space-y-1">
                <li className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  Active: Balance ₹50 or more
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                  Low Balance: Under ₹50 remaining
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
                  Frozen / Empty: Blocked at counter
                </li>
              </ul>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'share' && (
        <div className="mt-6 space-y-6">
          <form
            onSubmit={handleCreateShare}
            className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs"
          >
            <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
              <Share2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              Generate Shared Pass
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="share-label" className="block text-xs font-medium text-stone-600">
                  Friend / Label (Optional)
                </label>
                <input
                  id="share-label"
                  type="text"
                  maxLength={100}
                  value={shareLabel}
                  onChange={(e) => setShareLabel(e.target.value)}
                  placeholder="e.g. Rohan (Lab partner)"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                />
              </div>
              <div>
                <label htmlFor="share-limit" className="block text-xs font-medium text-stone-600">
                  Max Spending Limit (₹)
                </label>
                <input
                  id="share-limit"
                  type="number"
                  min="1"
                  max="5000"
                  step="1"
                  required
                  value={shareLimit}
                  onChange={(e) => {
                    setShareLimit(e.target.value);
                    setShareError('');
                  }}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-stone-600">Expires In</p>
                <GlassChips
                  ariaLabel="Shared pass duration"
                  options={EXPIRY_CHIPS}
                  value={shareMinutes}
                  onChange={setShareMinutes}
                  className="mt-1.5"
                />
              </div>
              <button
                type="button"
                aria-pressed={singleUse}
                onClick={() => setSingleUse((v) => !v)}
                className={`pw-press min-h-[38px] rounded-full border px-3.5 text-xs font-semibold ${
                  singleUse
                    ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/25'
                    : 'border-stone-200 bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                {singleUse ? 'Single-Use: ON' : 'Multi-Use until cap'}
              </button>
            </div>

            {shareError && (
              <p role="alert" className="animate-fade-in-up mt-3 text-xs font-medium text-rose-700">
                {shareError}
              </p>
            )}

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={busy !== '' || pass.is_frozen}
                className={`min-h-[42px] px-6 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {busy === 'share' ? 'Generating...' : 'Create Shared Pass'}
              </button>
            </div>
          </form>

          {pass.shared_passes.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
              <Share2 className="mx-auto h-9 w-9 text-stone-400" aria-hidden="true" />
              <p className="mt-2 text-sm text-stone-600">No shared passes yet.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Active ({activeShares.length}) &amp; Past ({pass.shared_passes.length - activeShares.length})
              </p>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {pass.shared_passes.map((sp) => {
                  const cd = formatCountdown(sp.expires_at, nowMs);
                  const isActive = sp.status === 'active' && !cd.isLocked;
                  return (
                    <article
                      key={sp.id}
                      className={`rounded-2xl border p-5 ${
                        isActive
                          ? 'border-stone-200 bg-white shadow-xs'
                          : 'border-stone-200/80 bg-stone-50 opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-stone-900">
                          {sp.recipient_label || 'Shared Pass'}
                        </span>
                        <span
                          className={`inline-flex shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                            isActive
                              ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                              : SEMANTIC_EXPIRED_CLS
                          }`}
                        >
                          {isActive
                            ? cd.label.replace(/^Locks in /, 'Active · ')
                            : sp.status === 'revoked'
                              ? 'Revoked'
                              : sp.status === 'used'
                                ? 'Used'
                                : 'Expired'}
                        </span>
                      </div>

                      <div className="mt-3 flex items-center gap-4">
                        <div
                          className={`shrink-0 rounded-xl border p-1 ${
                            isActive ? 'border-emerald-200 bg-white' : 'border-stone-200 bg-stone-100 grayscale'
                          }`}
                        >
                          <QRCodeSVG value={sp.share_code} size={96} level="M" includeMargin />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1 text-xs">
                          <p className="truncate font-mono font-semibold text-stone-800">
                            {sp.share_code}
                          </p>
                          <p className="tabular-nums text-stone-600">
                            Remaining: <strong className="text-stone-900">{formatRupeesFromPaise(sp.remaining_paise)}</strong> / {formatRupeesFromPaise(sp.max_amount_paise)}
                          </p>
                          <p className="text-stone-500">
                            {sp.single_use ? 'Single-use' : 'Multi-use'} · Created {formatTimestamp(sp.created_at)}
                          </p>
                          {isActive && (
                            <div className="flex flex-wrap gap-1.5 pt-1.5">
                              <button
                                type="button"
                                onClick={() => copyText(`sp-${sp.id}`, sp.share_code, 'Share code')}
                                className={`inline-flex min-h-[32px] items-center gap-1 px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                              >
                                {copiedKey === `sp-${sp.id}` ? (
                                  <Check className="pw-badge-pop h-3 w-3 text-emerald-700" aria-hidden="true" />
                                ) : (
                                  <Copy className="h-3 w-3" aria-hidden="true" />
                                )}
                                Copy
                              </button>
                              <button
                                type="button"
                                disabled={busy === `revoke-${sp.id}`}
                                onClick={() => handleRevoke(sp.id)}
                                className={`min-h-[32px] px-3 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                              >
                                {busy === `revoke-${sp.id}` ? 'Revoking...' : 'Revoke'}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'transactions' && (
        <div className="mt-5 space-y-4">
          {monthlyBills.length > 0 && (
            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  Monthly Canteen Statement ({monthlyBills[0].bill_month})
                </p>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold capitalize text-emerald-800">
                  Prepaid · {monthlyBills[0].status}
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs tabular-nums">
                <div className="rounded-xl border border-stone-100 bg-stone-50 px-3 py-2">
                  <p className="text-[10px] text-stone-500">Scans</p>
                  <p className="font-bold text-stone-900">{monthlyBills[0].meals_attended_count}</p>
                </div>
                <div className="rounded-xl border border-stone-100 bg-stone-50 px-3 py-2">
                  <p className="text-[10px] text-stone-500">Spent</p>
                  <p className="font-bold text-rose-700">{formatRupeesFromPaise(monthlyBills[0].canteen_spend_paise)}</p>
                </div>
                <div className="rounded-xl border border-stone-100 bg-stone-50 px-3 py-2">
                  <p className="text-[10px] text-stone-500">Top-Ups</p>
                  <p className="font-bold text-emerald-700">{formatRupeesFromPaise(monthlyBills[0].topups_paise)}</p>
                </div>
              </div>
            </div>
          )}
          {pass.transactions.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
              <History className="mx-auto h-9 w-9 text-stone-400" aria-hidden="true" />
              <p className="mt-2 text-sm text-stone-600">No canteen transactions yet.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
              {/* Mobile Stacked Cards */}
              <ul className="divide-y divide-stone-100 md:hidden">
                {pass.transactions.map((tx) => {
                  const meta = CANTEEN_TX_LABELS[tx.tx_type] || { label: tx.tx_type, tone: 'stone' };
                  const isCredit = tx.delta_paise > 0;
                  return (
                    <li key={`dm-${tx.id}`} className="flex items-start justify-between gap-3 px-4 py-3.5">
                      <div className="min-w-0 space-y-1">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                            meta.tone === 'emerald'
                              ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                              : meta.tone === 'amber'
                                ? 'border-amber-500/25 bg-amber-500/12 text-amber-800'
                                : 'border-rose-500/25 bg-rose-500/12 text-rose-700'
                          }`}
                        >
                          {meta.label}
                        </span>
                        <p className="text-xs text-stone-700">
                          {tx.note || '—'}
                          {tx.share_code && (
                            <span className="ml-1 font-mono text-[11px] text-stone-500">
                              ({tx.share_code})
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] tabular-nums text-stone-400">
                          {formatTimestamp(tx.created_at)}
                          {tx.actor_label ? ` · ${tx.actor_label}` : ''} ·{' '}
                          {tx.previous_balance_paise != null
                            ? `${formatRupeesFromPaise(tx.previous_balance_paise)} → ${formatRupeesFromPaise(tx.balance_after_paise)}`
                            : `Bal ${formatRupeesFromPaise(tx.balance_after_paise)}`}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 whitespace-nowrap text-sm font-bold tabular-nums ${
                          isCredit ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatRupeesFromPaise(tx.delta_paise, { showSign: true })}
                      </span>
                    </li>
                  );
                })}
              </ul>

              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
                    <tr>
                      <th className="px-4 py-3">Date &amp; Time</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Note / Code</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {pass.transactions.map((tx) => {
                      const meta = CANTEEN_TX_LABELS[tx.tx_type] || { label: tx.tx_type, tone: 'stone' };
                      const isCredit = tx.delta_paise > 0;
                      return (
                        <tr key={tx.id}>
                          <td className="px-4 py-3 text-xs tabular-nums text-stone-600">
                            {formatTimestamp(tx.created_at)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                meta.tone === 'emerald'
                                  ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                                  : meta.tone === 'amber'
                                    ? 'border-amber-500/25 bg-amber-500/12 text-amber-800'
                                    : 'border-rose-500/25 bg-rose-500/12 text-rose-700'
                              }`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-stone-700">
                            {tx.note || '—'}
                            {tx.share_code && (
                              <span className="ml-1.5 font-mono text-[11px] text-stone-500">
                                ({tx.share_code})
                              </span>
                            )}
                            {tx.actor_label && (
                              <span className="block text-[11px] text-stone-400">
                                By {tx.actor_label}
                              </span>
                            )}
                          </td>
                          <td
                            className={`px-4 py-3 text-right text-sm font-semibold tabular-nums ${
                              isCredit ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatRupeesFromPaise(tx.delta_paise, { showSign: true })}
                          </td>
                          <td className="px-4 py-3 text-right text-xs font-medium tabular-nums text-stone-700">
                            {tx.previous_balance_paise != null
                              ? `${formatRupeesFromPaise(tx.previous_balance_paise)} → ${formatRupeesFromPaise(tx.balance_after_paise)}`
                              : formatRupeesFromPaise(tx.balance_after_paise)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
      </div>

      {confirmAction && (
        <ModalShell
          onClose={() => setConfirmAction(null)}
          ariaLabelledBy="ds-confirm-action-title"
          maxWidth="max-w-sm"
        >
          {({ requestClose, closeBtnRef }) => (
            <div>
              <div className="flex items-start justify-between gap-3">
                <h2
                  id="ds-confirm-action-title"
                  className="pw-heading text-lg font-bold text-stone-900"
                >
                  {confirmAction === 'freeze' ? 'Freeze Canteen Pass?' : 'Rotate QR Code?'}
                </h2>
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={requestClose}
                  aria-label="Close confirmation dialog"
                  className={`inline-flex min-h-[36px] min-w-[36px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">
                {confirmAction === 'freeze'
                  ? 'All scans at the canteen counter (including shared passes) will be blocked until you unfreeze.'
                  : 'Your current QR screenshot and pass number will stop working immediately. A fresh QR will be issued.'}
              </p>
              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={requestClose}
                  className={`min-h-[40px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy !== ''}
                  onClick={confirmAction === 'freeze' ? handleToggleFreeze : handleRotateQr}
                  className={`min-h-[40px] px-4 text-xs font-semibold ${
                    confirmAction === 'freeze' ? SEMANTIC_RED_BTN_CLS : SEMANTIC_GREEN_SUBMIT_CLS
                  }`}
                >
                  {busy
                    ? 'Updating...'
                    : confirmAction === 'freeze'
                      ? 'Yes, Freeze Pass'
                      : 'Yes, Rotate QR'}
                </button>
              </div>
            </div>
          )}
        </ModalShell>
      )}
    </div>
  );
}
