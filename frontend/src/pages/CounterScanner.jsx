import { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  ImagePlus,
  QrCode,
  ScanLine,
  XOctagon,
} from 'lucide-react';
import { api } from '../api';
import {
  GlassSegmented,
  GlassSelect,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import {
  CANTEEN_TX_LABELS,
  formatMealType,
  formatRupeesFromPaise,
  formatRupeesWhole,
  formatShortDate,
  formatTimestamp,
  rupeesStringToPaise,
} from '../format';

const SCANNER_REGION_ID = 'platewise-qr-reader';

export function CounterScanner({ token, initialMealId }) {
  const [scanMode, setScanMode] = useState('hostel');
  const [meals, setMeals] = useState([]);
  const [mealId, setMealId] = useState(initialMealId ?? '');
  const [manualCode, setManualCode] = useState('');
  const [canteenAmount, setCanteenAmount] = useState('60');
  const [canteenNote, setCanteenNote] = useState('');
  const [canteenLedger, setCanteenLedger] = useState([]);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState(null);
  const [scanSeq, setScanSeq] = useState(0);
  const [walkinBusy, setWalkinBusy] = useState(false);
  const scannerRef = useRef(null);
  const fileInputRef = useRef(null);
  const lastScanRef = useRef({ code: '', ts: 0 });
  const modeRef = useRef(scanMode);
  const amountRef = useRef(canteenAmount);
  const noteRef = useRef(canteenNote);
  modeRef.current = scanMode;
  amountRef.current = canteenAmount;
  noteRef.current = canteenNote;

  const loadCanteenLedger = useCallback(async () => {
    try {
      const rows = await api.getManagerCanteenLedger(token);
      setCanteenLedger(rows.slice(0, 12));
    } catch {
      // Keep scanner usable even if ledger preview momentarily fails.
    }
  }, [token]);

  useEffect(() => {
    if (initialMealId) {
      setMealId(initialMealId);
    }
  }, [initialMealId]);

  useEffect(() => {
    api
      .getManagerMeals(token)
      .then((list) => {
        setMeals(list);
        if (!initialMealId && list.length > 0) {
          const upcoming = list
            .filter((m) => new Date(m.ends_at).getTime() >= Date.now())
            .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
          setMealId((prev) => prev || upcoming[0]?.id || list[0].id);
        }
      })
      .catch((err) => setCameraError(err.message || 'Could not load meals.'));
    loadCanteenLedger();
  }, [token, initialMealId, loadCanteenLedger]);

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) await instance.stop();
        instance.clear();
      } catch {
        // Ignore cleanup errors when camera is already released.
      }
    }
    setCameraActive(false);
  }, []);

  useEffect(() => () => void stopCamera(), [stopCamera]);

  const verifyPayload = useCallback(
    async (payload) => {
      const cleaned = payload.trim();
      if (!cleaned) return;
      if (modeRef.current === 'canteen') {
        const paise = rupeesStringToPaise(amountRef.current);
        if (!paise || paise < 100 || paise > 500000) {
          setResult({
            outcome: 'INVALID_QR',
            allowed: false,
            message: 'Enter a valid canteen charge amount between ₹1 and ₹5,000.',
          });
          setScanSeq((s) => s + 1);
          return;
        }
        setVerifying(true);
        try {
          const res = await api.redeemCanteenQr(token, {
            code: cleaned,
            amount_paise: paise,
            note: noteRef.current.trim() || null,
          });
          setResult({
            outcome: 'VERIFIED',
            allowed: true,
            subject_name: `${res.owner_name} (${res.owner_student_id || 'Day Scholar'})`,
            message: `${res.message} Remaining balance: ${formatRupeesFromPaise(res.balance_after_paise)}.`,
            checked_in_at: res.created_at,
          });
          setScanSeq((s) => s + 1);
          setCanteenNote('');
          await loadCanteenLedger();
        } catch (err) {
          setResult({
            outcome: 'INVALID_QR',
            allowed: false,
            message: err.message || 'Canteen pass redemption failed.',
          });
          setScanSeq((s) => s + 1);
        } finally {
          setVerifying(false);
        }
        return;
      }

      if (!mealId) return;
      setVerifying(true);
      try {
        const res = await api.verifyCheckin(token, Number(mealId), cleaned);
        setResult(res);
        setScanSeq((s) => s + 1);
      } catch (err) {
        setResult({
          outcome: 'INVALID_QR',
          allowed: false,
          message: err.message || 'Invalid QR code.',
        });
        setScanSeq((s) => s + 1);
      } finally {
        setVerifying(false);
      }
    },
    [token, mealId, loadCanteenLedger],
  );

  const startCamera = async () => {
    if (cameraStarting || cameraActive) return;
    setCameraError('');

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraError('Camera requires HTTPS. Use Scan Photo or paste code below.');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraError('Live camera unavailable in this browser. Use Scan Photo or paste code below.');
      return;
    }

    setCameraStarting(true);
    await stopCamera();

    const scanConfig = {
      fps: 10,
      qrbox: (viewfinderWidth, viewfinderHeight) => {
        const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
        const size = Math.max(120, Math.min(240, Math.floor(minEdge * 0.7)));
        return { width: size, height: size };
      },
      aspectRatio: 1.0,
    };

    const onDecode = (decodedText) => {
      const now = Date.now();
      if (decodedText === lastScanRef.current.code && now - lastScanRef.current.ts < 3000) {
        return;
      }
      lastScanRef.current = { code: decodedText, ts: now };
      void verifyPayload(decodedText);
    };

    const onMiss = () => {
      // Suppress continuous per-frame decode misses.
    };

    let html5Qr = null;
    const attemptStart = async (cameraIdOrConfig) => {
      if (html5Qr) {
        try {
          if (html5Qr.isScanning) await html5Qr.stop();
          html5Qr.clear();
        } catch {
          // Ignore cleanup errors before retry.
        }
      }
      html5Qr = new Html5Qrcode(SCANNER_REGION_ID);
      scannerRef.current = html5Qr;
      await html5Qr.start(cameraIdOrConfig, scanConfig, onDecode, onMiss);
    };

    try {
      try {
        await attemptStart({ facingMode: 'environment' });
      } catch (firstErr) {
        const errName = firstErr?.name || '';
        const errText = String(firstErr?.message || firstErr || '');
        if (errName === 'NotAllowedError' || /permission|denied/i.test(errText)) {
          throw firstErr;
        }
        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (!cameras || cameras.length === 0) {
          throw firstErr;
        }
        const preferred =
          cameras.find((c) => /back|rear|environment/i.test(c.label || '')) ||
          cameras[cameras.length - 1];
        await attemptStart(preferred.id);
      }

      // iOS Safari requires playsinline + muted + autoplay on injected <video>.
      const container = document.getElementById(SCANNER_REGION_ID);
      const videoEl = container?.querySelector('video');
      if (videoEl) {
        videoEl.setAttribute('playsinline', 'true');
        videoEl.setAttribute('webkit-playsinline', 'true');
        videoEl.setAttribute('muted', 'true');
        videoEl.muted = true;
        videoEl.autoplay = true;
        videoEl.play?.().catch(() => {});
      }
      setCameraActive(true);
    } catch (err) {
      if (html5Qr) {
        try {
          if (html5Qr.isScanning) await html5Qr.stop();
          html5Qr.clear();
        } catch {
          // Ignore cleanup errors.
        }
      }
      scannerRef.current = null;
      setCameraActive(false);
      const errName = err?.name || '';
      const errText = String(err?.message || err || '');
      if (errName === 'NotAllowedError' || /permission|denied/i.test(errText)) {
        setCameraError('Camera permission denied. Allow access in browser settings or use Scan Photo.');
      } else if (errName === 'NotReadableError' || /in use|readable/i.test(errText)) {
        setCameraError('Camera is busy in another app. Close it and retry, or use Scan Photo.');
      } else if (errName === 'NotFoundError' || /no camera|device not found/i.test(errText)) {
        setCameraError('No camera found. Use Scan Photo or paste the code below.');
      } else {
        setCameraError(errText || 'Camera unavailable. Use Scan Photo or paste the code below.');
      }
    } finally {
      setCameraStarting(false);
    }
  };

  const handleScanPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setCameraError('');
    setPhotoBusy(true);
    await stopCamera();
    try {
      const fileScanner = new Html5Qrcode(SCANNER_REGION_ID);
      const decodedText = await fileScanner.scanFile(file, false);
      fileScanner.clear();
      await verifyPayload(decodedText);
    } catch {
      setCameraError('No QR code found in that image. Try a clearer photo or paste code below.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleManualSubmit = async (event) => {
    event.preventDefault();
    await verifyPayload(manualCode);
    setManualCode('');
  };

  const handleEmergencyWalkin = async () => {
    if (!result?.user_id || !mealId) return;
    setWalkinBusy(true);
    try {
      const res = await api.emergencyWalkin(token, Number(mealId), result.user_id);
      setResult({
        outcome: 'VERIFIED',
        allowed: true,
        subject_name: result.subject_name,
        message: `Emergency walk-in approved (${formatRupeesWhole(-res.penalty_paise)} deducted).`,
        checkin_type: 'emergency_walkin',
        checked_in_at: res.checked_in_at,
      });
      setScanSeq((s) => s + 1);
    } catch (err) {
      setResult({
        ...result,
        walkinError: err.message || 'Emergency walk-in failed.',
      });
    } finally {
      setWalkinBusy(false);
    }
  };

  const selectedMeal = meals.find((m) => String(m.id) === String(mealId));

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Counter QR Scanner
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {scanMode === 'canteen'
              ? 'Scan Day Scholar passes or CS- share codes.'
              : 'Verify student plates, guest passes, and transfers.'}
          </p>
        </div>
        <GlassSegmented
          ariaLabel="Scanner mode"
          size="sm"
          nowrap
          value={scanMode}
          onChange={(next) => {
            setScanMode(next);
            setResult(null);
          }}
          options={[
            { value: 'hostel', label: 'Hostel Meal QR', mobileLabel: 'Hostel QR' },
            { value: 'canteen', label: 'Canteen QR Pass', mobileLabel: 'Canteen Pass' },
          ]}
        />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
      <div key={scanMode} className="animate-fade-in-up">
      {scanMode === 'hostel' ? (
        <div>
          <label htmlFor="scanner-meal" className="block text-sm font-medium text-stone-700">
            Active Meal Session
          </label>
          <GlassSelect
            id="scanner-meal"
            ariaLabel="Active meal session"
            value={String(mealId ?? '')}
            onChange={(val) => {
              setMealId(Number(val));
              setResult(null);
            }}
            options={meals.slice(0, 30).map((m) => ({
              value: String(m.id),
              label: `${formatShortDate(m.meal_date)} · ${formatMealType(m.meal_type)}`,
            }))}
            className="mt-1.5"
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:grid-cols-2">
          <div>
            <label htmlFor="canteen-amt" className="block text-xs font-medium text-stone-600">
              Charge Amount (₹)
            </label>
            <input
              id="canteen-amt"
              type="number"
              min="1"
              max="5000"
              step="1"
              value={canteenAmount}
              onChange={(e) => setCanteenAmount(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm tabular-nums text-stone-900"
            />
          </div>
          <div>
            <label htmlFor="canteen-note" className="block text-xs font-medium text-stone-600">
              Order Note (Optional)
            </label>
            <input
              id="canteen-note"
              type="text"
              maxLength={120}
              value={canteenNote}
              onChange={(e) => setCanteenNote(e.target.value)}
              placeholder="e.g. Veg Thali + Chai"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
            />
          </div>
        </div>
      )}
      </div>

      {result && (
        <section
          key={`${scanSeq}-${result.outcome}`}
          role={result.outcome === 'VERIFIED' ? 'status' : 'alert'}
          className={`mt-5 rounded-2xl border p-5 backdrop-blur-sm ${
            result.outcome === 'VERIFIED'
              ? 'pw-scan-verified border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
              : result.outcome === 'DUPLICATE_SCAN'
                ? 'pw-scan-duplicate border-amber-500/25 bg-amber-500/12 text-amber-800'
                : 'pw-scan-blocked border-rose-500/25 bg-rose-500/12 text-rose-700'
          }`}
        >
          <div className="flex items-start gap-3.5">
            {result.outcome === 'VERIFIED' ? (
              <CheckCircle2 className="mt-0.5 h-8 w-8 shrink-0 text-emerald-600" aria-hidden="true" />
            ) : result.outcome === 'DUPLICATE_SCAN' ? (
              <AlertTriangle className="mt-0.5 h-8 w-8 shrink-0 text-amber-600" aria-hidden="true" />
            ) : (
              <XOctagon className="mt-0.5 h-8 w-8 shrink-0 text-rose-600" aria-hidden="true" />
            )}

            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold">
                {result.outcome === 'VERIFIED'
                  ? `${result.subject_name || 'Guest'} — ${scanMode === 'canteen' ? 'Payment Approved' : 'Plate Approved'}`
                  : result.outcome === 'OPTED_OUT_BLOCK'
                    ? `Blocked: ${result.subject_name || 'Student'} Opted Out`
                    : result.outcome === 'DUPLICATE_SCAN'
                      ? 'Duplicate Scan Blocked'
                      : 'Scan Rejected'}
              </p>
              <p className="mt-1 text-sm">
                {result.outcome === 'OPTED_OUT_BLOCK' && result.opted_out_at
                  ? `Opted out at ${formatTimestamp(result.opted_out_at)} — cannot check in.`
                  : result.outcome === 'DUPLICATE_SCAN' && result.checked_in_at
                    ? `Already checked in at ${formatTimestamp(result.checked_in_at)}.`
                    : result.message}
              </p>

              {result.walkinError && (
                <p className="mt-2 text-xs font-semibold text-rose-700">{result.walkinError}</p>
              )}

              {scanMode === 'hostel' && result.outcome === 'OPTED_OUT_BLOCK' && result.user_id && (
                <button
                  type="button"
                  disabled={walkinBusy}
                  onClick={handleEmergencyWalkin}
                  className={`mt-3 min-h-[40px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                >
                  {walkinBusy
                    ? 'Processing...'
                    : `Allow Emergency Walk-In (-${formatRupeesWhole(
                        selectedMeal?.credit_value_paise || 4500,
                      )})`}
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-stone-800 bg-stone-950 p-4 text-stone-50 shadow-xs sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm font-medium text-stone-200">
            <ScanLine className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            Camera Scanner
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              aria-label="Scan QR from image or photo"
              onChange={handleScanPhoto}
              className="hidden"
            />
            <button
              type="button"
              disabled={photoBusy || cameraStarting}
              onClick={() => fileInputRef.current?.click()}
              className="pw-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-stone-700 bg-stone-800/80 px-3.5 text-xs font-semibold text-stone-200 backdrop-blur-sm hover:border-emerald-400/50 hover:bg-emerald-500/20 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              {photoBusy ? 'Reading...' : 'Upload Image'}
            </button>
            <button
              type="button"
              disabled={cameraStarting || photoBusy}
              onClick={cameraActive ? stopCamera : startCamera}
              className={`pw-press inline-flex min-h-[40px] items-center gap-2 rounded-full border border-stone-700 bg-stone-800/80 px-4 text-xs font-semibold text-stone-200 backdrop-blur-sm disabled:cursor-not-allowed disabled:opacity-50 ${
                cameraActive
                  ? 'hover:border-rose-400/50 hover:bg-rose-500/20 hover:text-rose-200'
                  : 'hover:border-emerald-400/50 hover:bg-emerald-500/20 hover:text-emerald-200'
              }`}
            >
              {cameraActive ? (
                <>
                  <CameraOff className="h-4 w-4" aria-hidden="true" />
                  Stop Camera
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  {cameraStarting ? 'Starting...' : 'Start Camera'}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Keep #platewise-qr-reader completely empty of React children so html5-qrcode can mutate/clear it safely. */}
        <div className="relative min-h-[260px] overflow-hidden rounded-xl border border-stone-800 bg-stone-900">
          <div
            id={SCANNER_REGION_ID}
            className="min-h-[260px] w-full [&_video]:h-full [&_video]:min-h-[260px] [&_video]:w-full [&_video]:object-cover"
          />
          {!cameraActive && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-5 text-center">
              <p className="text-sm leading-relaxed text-stone-400">
                {cameraStarting
                  ? 'Requesting camera access...'
                  : 'Start camera, scan a photo, or paste code below.'}
              </p>
            </div>
          )}
        </div>

        {cameraError && (
          <p className="mt-3 rounded-xl border border-amber-500/40 bg-amber-950/60 px-3 py-2 text-xs text-amber-200">
            {cameraError}
          </p>
        )}
      </section>

      <form
        onSubmit={handleManualSubmit}
        className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
      >
        <label htmlFor="manual-qr" className="block text-sm font-medium text-stone-700">
          {scanMode === 'canteen'
            ? 'Day Scholar QR / Shared Code Input'
            : 'Manual Code / QR Token Fallback'}
        </label>
        <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
          <input
            id="manual-qr"
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder={
              scanMode === 'canteen'
                ? 'Paste Day Scholar QR JWT or CS-...'
                : 'Paste student QR JWT or GP-...'
            }
            className="min-h-[44px] flex-1 rounded-xl border border-stone-200 bg-white px-3 font-mono text-sm text-stone-900 placeholder:font-sans placeholder:text-stone-400"
          />
          <button
            type="submit"
            disabled={verifying || !manualCode.trim() || (scanMode === 'hostel' && !mealId)}
            className={`min-h-[44px] px-6 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
          >
            {verifying
              ? 'Processing...'
              : scanMode === 'canteen'
                ? `Charge ₹${canteenAmount || '0'}`
                : 'Verify Plate'}
          </button>
        </div>
      </form>
        </div>

        <div className="space-y-4 lg:col-span-5">
          {!result && (
            <section className="rounded-2xl border border-dashed border-stone-300 bg-white/70 p-6 text-center">
              <QrCode className="mx-auto h-9 w-9 text-stone-400" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-stone-800">Ready to verify</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                Scan a live QR, upload a screenshot, or paste a token to see instant green, amber,
                or red check-in status here.
              </p>
            </section>
          )}

      {scanMode === 'canteen' && (
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <h2 className="flex items-center gap-2 text-sm font-bold text-stone-900">
            <QrCode className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Recent Canteen Transactions
          </h2>
          {canteenLedger.length === 0 ? (
            <p className="mt-2 text-xs text-stone-500">No canteen scans yet.</p>
          ) : (
            <>
              <ul className="mt-3 divide-y divide-stone-100 md:hidden">
                {canteenLedger.map((tx) => {
                  const meta = CANTEEN_TX_LABELS[tx.tx_type] || { label: tx.tx_type };
                  return (
                    <li key={`cm-${tx.id}`} className="flex items-start justify-between gap-2 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-stone-900">
                          {tx.student_name || `User #${tx.user_id}`}
                        </p>
                        <p className="text-[11px] text-stone-500">
                          {meta.label} · {formatTimestamp(tx.created_at)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-bold tabular-nums ${
                          tx.delta_paise > 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatRupeesFromPaise(tx.delta_paise, { showSign: true })}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-3 hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-200 text-stone-500">
                    <tr>
                      <th className="py-2 pr-3">Time</th>
                      <th className="py-2 pr-3">Day Scholar</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {canteenLedger.map((tx) => {
                      const meta = CANTEEN_TX_LABELS[tx.tx_type] || { label: tx.tx_type };
                      return (
                        <tr key={tx.id}>
                          <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-stone-500">
                            {formatTimestamp(tx.created_at)}
                          </td>
                          <td className="py-2 pr-3 font-medium text-stone-800">
                            {tx.student_name || `User #${tx.user_id}`}
                            <span className="block text-[10px] font-normal text-stone-500">
                              {meta.label}
                              {tx.share_code ? ` · ${tx.share_code}` : ''}
                            </span>
                          </td>
                          <td
                            className={`whitespace-nowrap py-2 text-right font-semibold tabular-nums ${
                              tx.delta_paise > 0 ? 'text-emerald-700' : 'text-rose-700'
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
        </section>
      )}
        </div>
      </div>
    </div>
  );
}
