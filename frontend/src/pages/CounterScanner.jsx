import { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  ScanLine,
  XOctagon,
} from 'lucide-react';
import { api } from '../api';
import {
  GlassSelect,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from '../components/GlassControls';
import {
  formatMealType,
  formatRupeesWhole,
  formatShortDate,
  formatTimestamp,
} from '../format';

const SCANNER_REGION_ID = 'platewise-qr-reader';

export function CounterScanner({ token, initialMealId }) {
  const [meals, setMeals] = useState([]);
  const [mealId, setMealId] = useState(initialMealId ?? '');
  const [manualCode, setManualCode] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState(null);
  const [walkinBusy, setWalkinBusy] = useState(false);
  const scannerRef = useRef(null);
  const lastScanRef = useRef({ code: '', ts: 0 });

  useEffect(() => {
    api
      .getManagerMeals(token)
      .then((list) => {
        setMeals(list);
        if (!initialMealId && list.length > 0) {
          const upcoming = list
            .filter((m) => new Date(m.ends_at).getTime() >= Date.now())
            .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
          setMealId(upcoming[0]?.id ?? list[0].id);
        }
      })
      .catch((err) => setCameraError(err.message || 'Could not load meals.'));
  }, [token, initialMealId]);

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
      if (!cleaned || !mealId) return;
      setVerifying(true);
      try {
        const res = await api.verifyCheckin(token, Number(mealId), cleaned);
        setResult(res);
      } catch (err) {
        setResult({
          outcome: 'INVALID_QR',
          allowed: false,
          message: err.message || 'Invalid QR code.',
        });
      } finally {
        setVerifying(false);
      }
    },
    [token, mealId],
  );

  const startCamera = async () => {
    setCameraError('');
    try {
      const html5Qr = new Html5Qrcode(SCANNER_REGION_ID);
      scannerRef.current = html5Qr;
      await html5Qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          const now = Date.now();
          if (
            decodedText === lastScanRef.current.code &&
            now - lastScanRef.current.ts < 3000
          ) {
            return;
          }
          lastScanRef.current = { code: decodedText, ts: now };
          void verifyPayload(decodedText);
        },
        () => {
          // Suppress continuous per-frame decode misses.
        },
      );
      setCameraActive(true);
    } catch (err) {
      scannerRef.current = null;
      setCameraActive(false);
      setCameraError(
        err?.message || 'Camera unavailable. Use the manual code input below to verify.',
      );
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
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
        Counter QR Scanner
      </h1>
      <p className="mt-0.5 text-sm text-stone-600">
        Blocks ghost opt-outs and duplicate plates in real time.
      </p>

      <div className="mt-5">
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

      {result && (
        <section
          key={`${result.outcome}-${result.user_id ?? ''}-${result.checked_in_at ?? result.opted_out_at ?? ''}-${result.message ?? ''}`}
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
                  ? `${result.subject_name || 'Guest'} — Plate Approved`
                  : result.outcome === 'OPTED_OUT_BLOCK'
                    ? `Blocked: ${result.subject_name || 'Student'} Opted Out`
                    : result.outcome === 'DUPLICATE_SCAN'
                      ? 'Duplicate Scan Blocked'
                      : 'Invalid QR Code'}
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

              {result.outcome === 'OPTED_OUT_BLOCK' && result.user_id && (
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

      <section className="mt-5 rounded-2xl border border-stone-800 bg-stone-950 p-4 text-stone-50 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm font-medium text-stone-200">
            <ScanLine className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            Camera Scanner
          </p>
          <button
            type="button"
            onClick={cameraActive ? stopCamera : startCamera}
            className={`pw-press inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-xs font-semibold backdrop-blur-sm ${
              cameraActive
                ? 'border-rose-400/40 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                : 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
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
                Start Camera
              </>
            )}
          </button>
        </div>

        <div
          id={SCANNER_REGION_ID}
          className="flex min-h-[220px] items-center justify-center overflow-hidden rounded-xl border border-stone-800 bg-stone-900"
        >
          {!cameraActive && (
            <p className="px-4 text-center text-sm text-stone-400">
              Click &ldquo;Start Camera&rdquo; to scan a student QR or guest pass, or paste the
              code below.
            </p>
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
        className="mt-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
      >
        <label htmlFor="manual-qr" className="block text-sm font-medium text-stone-700">
          Manual Code / QR Token Fallback
        </label>
        <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
          <input
            id="manual-qr"
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Paste student QR JWT or GP-..."
            className="min-h-[44px] flex-1 rounded-xl border border-stone-200 bg-white px-3 font-mono text-sm text-stone-900 placeholder:font-sans placeholder:text-stone-400"
          />
          <button
            type="submit"
            disabled={verifying || !manualCode.trim() || !mealId}
            className={`min-h-[44px] px-6 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
          >
            {verifying ? 'Verifying...' : 'Verify Plate'}
          </button>
        </div>
      </form>
    </div>
  );
}
