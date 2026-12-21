import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  History,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  Share2,
  Snowflake,
  Unlock,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../api';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  SEMANTIC_EXPIRED_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import { PassCodeBadge } from '../components/PassCodeBadge';
import { ListCardsSkeleton } from '../components/Skeletons';
import { useToast } from '../context/ToastContext';
import { useValueChangeFlash } from '../hooks/useValueChangeFlash';
import {
  CANTEEN_PASS_STATUS_META,
  CANTEEN_TX_LABELS,
  formatCountdown,
  formatRupeesFromPaise,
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
  onNotificationsChange,
  onBalanceChange,
}) {
  const { showToast } = useToast();
  const [pass, setPass] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [customTopup, setCustomTopup] = useState('');
  const [pendingTopupPaise, setPendingTopupPaise] = useState(null);
  const [topupError, setTopupError] = useState('');
  const [shareLabel, setShareLabel] = useState('');
  const [shareLimit, setShareLimit] = useState('100');
  const [shareMinutes, setShareMinutes] = useState('60');
  const [singleUse, setSingleUse] = useState(true);
  const [shareError, setShareError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const balanceFlash = useValueChangeFlash(pass?.balance_paise);

  const loadPass = useCallback(async () => {
    try {
      const data = await api.getCanteenPass(token);
      setPass(data);
      onBalanceChange?.(data.balance_paise, data.pass_status);
      setNowMs(Date.now());
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not load Canteen QR Pass.' });
    } finally {
      setLoading(false);
    }
  }, [token, showToast, onBalanceChange]);

  useEffect(() => {
    loadPass();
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

  const requestTopupConfirm = (amountPaise) => {
    setTopupError('');
    if (!amountPaise || amountPaise < 1000 || amountPaise > 500000) {
      setTopupError('Enter an amount between ₹10 and ₹5,000.');
      return;
    }
    setPendingTopupPaise(amountPaise);
  };

  const handleTopup = async (amountPaise) => {
    setTopupError('');
    if (!amountPaise || amountPaise < 1000 || amountPaise > 500000) {
      setTopupError('Enter an amount between ₹10 and ₹5,000.');
      return;
    }
    setBusy(`topup-${amountPaise}`);
    try {
      const updated = await api.topupCanteen(token, amountPaise);
      setPass(updated);
      onBalanceChange?.(updated.balance_paise, updated.pass_status);
      setCustomTopup('');
      setPendingTopupPaise(null);
      showToast({
        tone: 'emerald',
        text: `Added ${formatRupeesFromPaise(amountPaise)} to your Canteen Pass.`,
      });
      onNotificationsChange?.();
    } catch (err) {
      setTopupError(err.message || 'Top-up failed.');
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
          onClick={loadPass}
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
            onClick={loadPass}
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

            <div
              key={pass.qr_version}
              className={`animate-fade-in-up mt-5 rounded-2xl border p-2 transition-opacity duration-200 ${
                pass.is_frozen || pass.balance_paise <= 0
                  ? 'border-stone-200 bg-stone-100 opacity-50 grayscale'
                  : 'border-emerald-500/20 bg-white shadow-xs'
              }`}
            >
              <QRCodeSVG
                value={pass.pass_code || pass.qr_token}
                size={208}
                level="M"
                includeMargin
                fgColor="#1c1917"
              />
            </div>

            {pass.pass_code && (
              <PassCodeBadge
                code={pass.pass_code}
                label="Pass Number (if QR won't scan)"
                hint="Rotates immediately when you tap Rotate QR."
                muted={pass.is_frozen || pass.balance_paise <= 0}
                className="mt-4"
              />
            )}

            <p className="mt-4 text-2xl font-bold tabular-nums text-stone-900">
              {formatRupeesFromPaise(pass.balance_paise)}
            </p>
            <p className="mt-0.5 text-xs text-stone-500">
              QR v{pass.qr_version} · {pass.name}
            </p>

            <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-center">
              <button
                type="button"
                disabled={busy !== ''}
                onClick={handleToggleFreeze}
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
                onClick={handleRotateQr}
                className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                Rotate QR
              </button>
            </div>
          </section>

          {/* Add Balance / Top-Up */}
          <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
            <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
              <Plus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              Add Balance (Top-Up)
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
              Instant credit added to your canteen ledger.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {QUICK_TOPUP_PAISE.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  disabled={busy !== ''}
                  onClick={() => requestTopupConfirm(amt)}
                  className={`min-h-[44px] text-sm font-semibold tabular-nums ${
                    pendingTopupPaise === amt
                      ? 'pw-press rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-800'
                      : SEMANTIC_GREEN_BTN_CLS
                  }`}
                >
                  {busy === `topup-${amt}` ? 'Adding...' : `+ ${formatRupeesFromPaise(amt)}`}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                requestTopupConfirm(rupeesStringToPaise(customTopup));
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
                    setPendingTopupPaise(null);
                  }}
                  placeholder="e.g. 250"
                  className="min-h-[42px] flex-1 rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900"
                />
                <button
                  type="submit"
                  disabled={busy !== '' || !customTopup}
                  className={`min-h-[42px] px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  Continue
                </button>
              </div>
              {pendingTopupPaise != null && (
                <div
                  role="status"
                  className="animate-fade-in-up flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-950"
                >
                  <span>
                    Add <strong className="tabular-nums">{formatRupeesFromPaise(pendingTopupPaise)}</strong> to your Canteen Pass?
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy !== ''}
                      onClick={() => setPendingTopupPaise(null)}
                      className={`min-h-[32px] px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy !== ''}
                      onClick={() => void handleTopup(pendingTopupPaise)}
                      className={`min-h-[32px] px-3.5 text-xs font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                    >
                      {busy.startsWith('topup-') ? 'Adding...' : 'Confirm'}
                    </button>
                  </div>
                </div>
              )}
              {topupError && (
                <p role="alert" className="animate-fade-in-up text-xs font-medium text-rose-700">
                  {topupError}
                </p>
              )}
            </form>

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
        <div className="mt-5">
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
    </div>
  );
}
