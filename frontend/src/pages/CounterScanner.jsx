import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  KeyRound,
  QrCode,
  X,
  XOctagon,
} from 'lucide-react';
import { api } from '../api';
import {
  GLASS_NEUTRAL_BTN_CLS,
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

const FALLBACK_REGION_ID = 'platewise-qr-fallback-reader';
const FILE_DECODE_ID = 'platewise-qr-file-decoder';
const DUPLICATE_COOLDOWN_MS = 3000;
const AUTO_RESET_MS = 1500;
const QUICK_AMOUNTS = ['20', '40', '60', '100'];

function cleanScanMessage(msg) {
  return String(msg || '').replace(
    /^(INVALID_QR|PASS_FROZEN|REVOKED_PASS|USED_PASS|EXPIRED_PASS):\s*/i,
    '',
  );
}

function playFeedback(kind) {
  try {
    if (navigator.vibrate) {
      navigator.vibrate(kind === 'ok' ? [45] : [120, 40, 120]);
    }
  } catch {
    // Haptics optional.
  }
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    if (kind === 'ok') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1175, ctx.currentTime + 0.055);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.start();
      osc.stop(ctx.currentTime + 0.17);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, ctx.currentTime);
      osc.frequency.setValueAtTime(190, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.23);
    }
    window.setTimeout(() => ctx.close().catch(() => {}), 320);
  } catch {
    // Audio optional.
  }
}

async function hasNativeQrDetector() {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) return false;
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    return Array.isArray(formats) && formats.includes('qr_code');
  } catch {
    return false;
  }
}

async function loadHtml5Qrcode() {
  return import('html5-qrcode');
}

async function safeStopHtml5Instance(instance, ScannerState) {
  if (!instance) return;
  try {
    const state = typeof instance.getState === 'function' ? instance.getState() : null;
    const isActive = ScannerState
      ? state === ScannerState.SCANNING || state === ScannerState.PAUSED
      : Boolean(instance.isScanning);
    if (isActive) {
      await instance.stop();
    }
  } catch {
    // Ignore stop errors during StrictMode teardown or rapid restarts.
  }
  try {
    instance.clear();
  } catch {
    // Ignore clear errors if DOM container unmounted.
  }
}

async function prepareImageFile(file) {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1024;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const pad = 40;
  const canvas = document.createElement('canvas');
  canvas.width = w + pad * 2;
  canvas.height = h + pad * 2;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, pad, pad, w, h);
  bitmap.close?.();
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        resolve(blob ? new File([blob], 'qr-normalized.png', { type: 'image/png' }) : file);
      },
      'image/png',
      1,
    );
  });
}

export function CounterScanner({ token, initialMealId }) {
  const [scanMode, setScanMode] = useState('hostel');
  const [meals, setMeals] = useState([]);
  const [mealId, setMealId] = useState(initialMealId ?? '');
  const [canteenAmount, setCanteenAmount] = useState('60');
  const [canteenNote, setCanteenNote] = useState('');
  const [canteenLedger, setCanteenLedger] = useState([]);
  const [recentScans, setRecentScans] = useState([]);
  const [sessionCounts, setSessionCounts] = useState({ scanned: 0, total: 0 });

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraEngine, setCameraEngine] = useState(''); // 'native' | 'zxing' | ''
  const [cameraError, setCameraError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const [isReconnecting, setIsReconnecting] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [scanOverlay, setScanOverlay] = useState(null); // { tone: 'ok' | 'err', title, studentId, subtitle }
  const [lastResult, setLastResult] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [walkinBusy, setWalkinBusy] = useState(false);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');

  const mountedRef = useRef(true);
  const transitionLockRef = useRef(false);
  const startGenRef = useRef(0);
  const overlayTimerRef = useRef(null);
  const html5StateEnumRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const trackRef = useRef(null);
  const detectTimerRef = useRef(null);
  const detectBusyRef = useRef(false);
  const html5QrRef = useRef(null);
  const fileInputRef = useRef(null);
  const manualInputRef = useRef(null);
  const lastScanRef = useRef({ code: '', ts: 0 });
  const modeRef = useRef(scanMode);
  const mealIdRef = useRef(mealId);
  const amountRef = useRef(canteenAmount);
  const noteRef = useRef(canteenNote);

  modeRef.current = scanMode;
  mealIdRef.current = mealId;
  amountRef.current = canteenAmount;
  noteRef.current = canteenNote;

  const loadCanteenLedger = useCallback(async () => {
    try {
      const rows = await api.getManagerCanteenLedger(token);
      if (mountedRef.current) setCanteenLedger(rows.slice(0, 10));
    } catch {
      // Keep scanner usable even if ledger preview momentarily fails.
    }
  }, [token]);

  const loadSessionCounts = useCallback(
    async (targetMealId) => {
      if (!targetMealId) return;
      try {
        const prep = await api.getPrepSummary(token, Number(targetMealId));
        if (mountedRef.current) {
          setSessionCounts({
            scanned: Number(prep.checked_in_count || 0),
            total: Number(prep.confirmed_plates_to_prepare ?? prep.plates_to_cook ?? 0),
          });
        }
      } catch {
        // Non-critical live counter.
      }
    },
    [token],
  );

  const pushRecentScan = useCallback((entry) => {
    setRecentScans((prev) =>
      [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          ts: new Date().toISOString(),
          ...entry,
        },
        ...prev,
      ].slice(0, 8),
    );
  }, []);

  useEffect(() => {
    const onOnline = () => setIsReconnecting(false);
    const onOffline = () => setIsReconnecting(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (initialMealId) setMealId(initialMealId);
  }, [initialMealId]);

  useEffect(() => {
    api
      .getManagerMeals(token)
      .then((list) => {
        if (!mountedRef.current) return;
        setMeals(list);
        if (!initialMealId && list.length > 0) {
          const upcoming = list
            .filter((m) => new Date(m.ends_at).getTime() >= Date.now())
            .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
          setMealId((prev) => prev || upcoming[0]?.id || list[0].id);
        }
      })
      .catch((err) => {
        if (mountedRef.current) setCameraError(err.message || 'Could not load meals.');
      });
  }, [token, initialMealId]);

  useEffect(() => {
    if (scanMode === 'canteen') {
      void loadCanteenLedger();
    } else if (mealId) {
      void loadSessionCounts(mealId);
    }
  }, [scanMode, mealId, loadCanteenLedger, loadSessionCounts]);

  useEffect(() => {
    if (manualOpen) {
      window.setTimeout(() => manualInputRef.current?.focus(), 60);
    }
  }, [manualOpen]);

  const clearOverlayTimer = useCallback(() => {
    if (overlayTimerRef.current) {
      window.clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = null;
    }
  }, []);

  const flashOverlay = useCallback(
    (tone, title, studentId = '', subtitle = '') => {
      clearOverlayTimer();
      setScanOverlay({ tone, title, studentId, subtitle });
      overlayTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setScanOverlay(null);
      }, AUTO_RESET_MS);
    },
    [clearOverlayTimer],
  );

  const stopCamera = useCallback(async ({ internal = false } = {}) => {
    if (!internal) startGenRef.current += 1;
    if (detectTimerRef.current) {
      window.clearInterval(detectTimerRef.current);
      detectTimerRef.current = null;
    }
    detectBusyRef.current = false;

    const instance = html5QrRef.current;
    html5QrRef.current = null;
    if (instance) {
      await safeStopHtml5Instance(instance, html5StateEnumRef.current);
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    trackRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (mountedRef.current) {
      setTorchOn(false);
      setTorchSupported(false);
      setCameraEngine('');
      setCameraActive(false);
    }
  }, []);

  const configureTrack = useCallback(async (track) => {
    trackRef.current = track;
    if (!track || typeof track.getCapabilities !== 'function') return;
    try {
      const caps = track.getCapabilities();
      const advanced = [];
      if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
        advanced.push({ focusMode: 'continuous' });
      }
      // Lock cleanly at 1.0x so we never over-zoom or crop QR quiet zones.
      if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number') {
        const z1 = Math.max(caps.zoom.min, Math.min(1, caps.zoom.max));
        advanced.push({ zoom: z1 });
      }
      if (advanced.length > 0) {
        await track.applyConstraints({ advanced }).catch(() => {});
      }
      if (mountedRef.current) setTorchSupported(Boolean(caps.torch));
    } catch {
      // Some browsers omit capabilities.
    }
  }, []);

  const verifyPayload = useCallback(
    async (payload, { fromManual = false } = {}) => {
      const cleaned = String(payload || '').trim();
      if (!cleaned) return;

      if (modeRef.current === 'canteen') {
        const paise = rupeesStringToPaise(amountRef.current);
        if (!paise || paise < 100 || paise > 500000) {
          playFeedback('err');
          flashOverlay('err', 'Invalid Amount', '', 'Enter ₹1 to ₹5,000');
          return;
        }
        setVerifying(true);
        try {
          const res = await api.redeemCanteenQr(token, {
            code: cleaned,
            amount_paise: paise,
            note: noteRef.current.trim() || null,
          });
          setIsReconnecting(false);
          playFeedback('ok');
          const balText = `Bal ${formatRupeesFromPaise(res.balance_after_paise)}`;
          flashOverlay(
            'ok',
            res.owner_name || 'Approved',
            res.owner_student_id || '',
            res.code_rotated ? `Paid · ${balText} · Code Retired` : `Paid · ${balText}`,
          );
          setLastResult({
            outcome: 'VERIFIED',
            subject_name: res.owner_name || 'Day Scholar',
            subject_student_id: res.owner_student_id || null,
            message: `${res.message} ${balText}.`,
          });
          pushRecentScan({
            name: res.owner_name || 'Day Scholar',
            studentId: res.owner_student_id || '',
            status: 'ok',
            label: `-${formatRupeesWhole(paise)}`,
          });
          setCanteenNote('');
          await loadCanteenLedger();
        } catch (err) {
          const isNetErr =
            err?.status === 0 ||
            err?.name === 'TypeError' ||
            /unable to reach|failed to fetch|network/i.test(String(err?.message || ''));
          if (isNetErr) setIsReconnecting(true);
          playFeedback('err');
          const msg = isNetErr
            ? 'Reconnecting… pass not charged'
            : cleanScanMessage(err.message || 'Payment blocked');
          flashOverlay('err', isNetErr ? 'Reconnecting…' : 'Blocked', '', msg);
          setLastResult({ outcome: 'INVALID_QR', subject_name: null, subject_student_id: null, message: msg });
          pushRecentScan({
            name: cleaned.slice(0, 18),
            studentId: '',
            status: 'err',
            label: isNetErr ? 'Offline' : 'Blocked',
          });
        } finally {
          setVerifying(false);
          if (fromManual) {
            window.setTimeout(() => manualInputRef.current?.focus(), 0);
          }
        }
        return;
      }

      if (!mealIdRef.current) {
        playFeedback('err');
        flashOverlay('err', 'Select Meal First', '', 'Pick an active meal above');
        return;
      }
      setVerifying(true);
      try {
        const res = await api.verifyCheckin(token, Number(mealIdRef.current), cleaned);
        setIsReconnecting(false);
        if (res.outcome === 'VERIFIED') {
          playFeedback('ok');
          flashOverlay(
            'ok',
            res.subject_name || 'Approved',
            res.subject_student_id || '',
            res.bill_updated ? 'Attendance Marked · Bill Updated' : 'Plate Approved',
          );
          pushRecentScan({
            name: res.subject_name || 'Student',
            studentId: res.subject_student_id || '',
            status: 'ok',
            label: 'Ate ✓',
          });
          void loadSessionCounts(mealIdRef.current);
        } else if (res.outcome === 'DUPLICATE_SCAN') {
          const hhmm = res.checked_in_at
            ? new Date(res.checked_in_at).toLocaleTimeString('en-IN', {
                timeZone: 'Asia/Kolkata',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })
            : '';
          playFeedback('err');
          flashOverlay(
            'err',
            'Already Scanned',
            res.subject_student_id || '',
            hhmm ? `Already scanned at ${hhmm}` : cleanScanMessage(res.message),
          );
          pushRecentScan({
            name: res.subject_name || 'Student',
            studentId: res.subject_student_id || '',
            status: 'err',
            label: 'Duplicate',
          });
        } else {
          playFeedback('err');
          flashOverlay(
            'err',
            res.outcome === 'OPTED_OUT_BLOCK' ? 'Opted Out — Blocked' : 'Not Verified',
            res.subject_student_id || '',
            res.subject_name || cleanScanMessage(res.message),
          );
          pushRecentScan({
            name: res.subject_name || cleaned.slice(0, 18),
            studentId: res.subject_student_id || '',
            status: 'err',
            label: res.outcome === 'OPTED_OUT_BLOCK' ? 'Opted Out' : 'Blocked',
          });
        }
        setLastResult(res);
      } catch (err) {
        const isNetErr = err?.name === 'TypeError' || /failed to fetch|network/i.test(String(err?.message || ''));
        if (isNetErr) setIsReconnecting(true);
        playFeedback('err');
        const msg = isNetErr
          ? 'Reconnecting… check Wi-Fi'
          : cleanScanMessage(err.message || 'Invalid QR or pass code');
        flashOverlay('err', isNetErr ? 'Reconnecting…' : 'Not Verified', '', msg);
        setLastResult({ outcome: 'INVALID_QR', subject_name: null, subject_student_id: null, message: msg });
        pushRecentScan({
          name: cleaned.slice(0, 18),
          studentId: '',
          status: 'err',
          label: isNetErr ? 'Offline' : 'Invalid',
        });
      } finally {
        setVerifying(false);
        if (fromManual) {
          window.setTimeout(() => manualInputRef.current?.focus(), 0);
        }
      }
    },
    [token, loadCanteenLedger, loadSessionCounts, pushRecentScan, flashOverlay],
  );

  const handleDecodedValue = useCallback(
    (rawValue) => {
      const cleaned = String(rawValue || '').trim();
      if (!cleaned) return;
      const key = cleaned.toUpperCase();
      const now = Date.now();
      if (key === lastScanRef.current.code && now - lastScanRef.current.ts < DUPLICATE_COOLDOWN_MS) {
        return;
      }
      lastScanRef.current = { code: key, ts: now };
      void verifyPayload(cleaned);
    },
    [verifyPayload],
  );

  const startCamera = useCallback(async () => {
    if (transitionLockRef.current) return;
    setCameraError('');
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraError('Camera needs HTTPS. Use Gallery Upload or Enter Pass Code.');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraError('Camera unavailable here. Use Gallery Upload or Enter Pass Code.');
      return;
    }

    transitionLockRef.current = true;
    const myGen = ++startGenRef.current;
    setCameraStarting(true);
    await stopCamera({ internal: true });

    const isStale = () => !mountedRef.current || myGen !== startGenRef.current;

    try {
      const nativeOk = await hasNativeQrDetector();
      if (isStale()) return;

      if (nativeOk) {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          });
        } catch (firstErr) {
          if (firstErr?.name === 'NotAllowedError') throw firstErr;
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        }
        if (isStale()) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        await configureTrack(track);

        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          videoEl.setAttribute('playsinline', 'true');
          videoEl.setAttribute('webkit-playsinline', 'true');
          videoEl.muted = true;
          await videoEl.play().catch(() => {});
        }

        // Full-frame native BarcodeDetector: fast & forgiving across ~100% of camera frame.
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        detectTimerRef.current = window.setInterval(async () => {
          const v = videoRef.current;
          if (!v || v.readyState < 2 || detectBusyRef.current) return;
          detectBusyRef.current = true;
          try {
            const codes = await detector.detect(v);
            if (codes && codes.length > 0 && codes[0].rawValue) {
              handleDecodedValue(codes[0].rawValue);
            }
          } catch {
            // Ignore transient frame read errors.
          } finally {
            detectBusyRef.current = false;
          }
        }, 100);

        setCameraEngine('native');
        setCameraActive(true);
      } else {
        const { Html5Qrcode, Html5QrcodeScannerState, Html5QrcodeSupportedFormats } =
          await loadHtml5Qrcode();
        html5StateEnumRef.current = Html5QrcodeScannerState;
        if (isStale()) return;

        const instance = new Html5Qrcode(FALLBACK_REGION_ID, {
          experimentalFeatures: { useBarCodeDetectorIfSupported: true },
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        html5QrRef.current = instance;

        const config = {
          fps: 15,
          qrbox: (w, h) => {
            const size = Math.max(160, Math.floor(Math.min(w, h) * 0.8));
            return { width: size, height: size };
          },
          videoConstraints: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          disableFlip: false,
        };

        try {
          await instance.start(
            { facingMode: 'environment' },
            config,
            (text) => handleDecodedValue(text),
            () => {},
          );
        } catch (firstErr) {
          if (firstErr?.name === 'NotAllowedError') throw firstErr;
          if (isStale()) {
            await safeStopHtml5Instance(instance, Html5QrcodeScannerState);
            return;
          }
          const cams = await Html5Qrcode.getCameras().catch(() => []);
          if (!cams.length) throw firstErr;
          const target =
            cams.find((c) => /back|rear|environment/i.test(c.label || '')) || cams[cams.length - 1];
          await safeStopHtml5Instance(instance, Html5QrcodeScannerState);
          const fallbackInst = new Html5Qrcode(FALLBACK_REGION_ID, {
            experimentalFeatures: { useBarCodeDetectorIfSupported: true },
            formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
            verbose: false,
          });
          html5QrRef.current = fallbackInst;
          await fallbackInst.start(
            target.id,
            { fps: config.fps, qrbox: config.qrbox, disableFlip: false },
            (text) => handleDecodedValue(text),
            () => {},
          );
        }

        if (isStale()) {
          const staleInst = html5QrRef.current;
          html5QrRef.current = null;
          await safeStopHtml5Instance(staleInst, Html5QrcodeScannerState);
          return;
        }

        const container = document.getElementById(FALLBACK_REGION_ID);
        const v = container?.querySelector('video');
        if (v) {
          v.setAttribute('playsinline', 'true');
          v.setAttribute('webkit-playsinline', 'true');
          v.muted = true;
          v.play?.().catch(() => {});
          const track = v.srcObject?.getVideoTracks?.()[0];
          if (track) await configureTrack(track);
        }
        setCameraEngine('zxing');
        setCameraActive(true);
      }
    } catch (err) {
      await stopCamera({ internal: true });
      if (isStale()) return;
      const errName = err?.name || '';
      const errText = String(err?.message || err || '');
      if (errName === 'NotAllowedError' || /permission|denied/i.test(errText)) {
        setCameraError('Allow camera access or use Gallery Upload / Enter Pass Code.');
      } else if (errName === 'NotFoundError' || /no camera|device not found/i.test(errText)) {
        setCameraError('No rear camera detected. Use Gallery Upload or Enter Pass Code.');
      } else {
        setCameraError('Could not start camera. Tap to retry or Enter Pass Code.');
      }
    } finally {
      transitionLockRef.current = false;
      if (mountedRef.current) setCameraStarting(false);
    }
  }, [stopCamera, configureTrack, handleDecodedValue]);

  useEffect(() => {
    mountedRef.current = true;
    void startCamera();
    return () => {
      mountedRef.current = false;
      clearOverlayTimer();
      void stopCamera();
    };
  }, [startCamera, stopCamera, clearOverlayTimer]);

  const toggleTorch = async () => {
    const track = trackRef.current;
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleScanPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setCameraError('');
    setPhotoBusy(true);
    try {
      let decoded = '';
      if (await hasNativeQrDetector()) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const bitmap = await createImageBitmap(file);
        const found = await detector.detect(bitmap).catch(() => []);
        bitmap.close?.();
        decoded = found?.[0]?.rawValue || '';
      }

      if (!decoded) {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await loadHtml5Qrcode();
        const fileScanner = new Html5Qrcode(FILE_DECODE_ID, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        try {
          const res = await fileScanner.scanFileV2(file, false);
          decoded = res?.decodedText || '';
        } catch {
          const normalized = await prepareImageFile(file);
          const res2 = await fileScanner.scanFileV2(normalized, false);
          decoded = res2?.decodedText || '';
        } finally {
          try {
            fileScanner.clear();
          } catch {
            // Ignore clear errors.
          }
        }
      }

      if (!decoded) throw new Error('No QR found');
      await verifyPayload(decoded);
    } catch {
      playFeedback('err');
      flashOverlay('err', 'No QR Found', '', 'Try a clearer photo or Enter Pass Code');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleManualSubmit = async (event) => {
    event.preventDefault();
    const val = manualCode.trim().toUpperCase();
    if (!val) {
      manualInputRef.current?.focus();
      return;
    }
    setManualCode('');
    await verifyPayload(val, { fromManual: true });
  };

  const handleEmergencyWalkin = async () => {
    if (!lastResult?.user_id || !mealId) return;
    setWalkinBusy(true);
    try {
      const res = await api.emergencyWalkin(token, Number(mealId), lastResult.user_id);
      playFeedback('ok');
      flashOverlay(
        'ok',
        lastResult.subject_name || 'Approved',
        lastResult.subject_student_id || '',
        `Walk-in approved (-${formatRupeesWhole(res.penalty_paise)})`,
      );
      setLastResult({
        outcome: 'VERIFIED',
        subject_name: lastResult.subject_name,
        subject_student_id: lastResult.subject_student_id,
        message: `Emergency walk-in approved (${formatRupeesWhole(-res.penalty_paise)} deducted).`,
      });
    } catch (err) {
      playFeedback('err');
      setLastResult((prev) => (prev ? { ...prev, walkinError: err.message || 'Walk-in failed.' } : prev));
    } finally {
      setWalkinBusy(false);
    }
  };

  const selectedMeal = meals.find((m) => String(m.id) === String(mealId));

  return (
    <div className="mx-auto max-w-5xl px-3 py-3 sm:px-6 sm:py-5 lg:px-8">
      <div id={FILE_DECODE_ID} className="hidden" aria-hidden="true" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        aria-label="Upload QR from gallery"
        onChange={handleScanPhoto}
        className="hidden"
      />

      {/* Slim Top Bar: Mode Pill + Meal Session / Quick-Deduct */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <GlassSegmented
          ariaLabel="Scanner mode"
          size="sm"
          nowrap
          value={scanMode}
          onChange={(next) => {
            setScanMode(next);
            setLastResult(null);
            setScanOverlay(null);
            lastScanRef.current = { code: '', ts: 0 };
          }}
          options={[
            { value: 'hostel', label: 'Hostel QR', mobileLabel: 'Hostel QR' },
            { value: 'canteen', label: 'Canteen Pass', mobileLabel: 'Canteen Pass' },
          ]}
        />

        {scanMode === 'hostel' ? (
          <GlassSelect
            id="scanner-meal"
            ariaLabel="Active meal session"
            value={String(mealId ?? '')}
            onChange={(val) => {
              setMealId(Number(val));
              setLastResult(null);
              lastScanRef.current = { code: '', ts: 0 };
            }}
            options={meals.slice(0, 30).map((m) => ({
              value: String(m.id),
              label: `${formatShortDate(m.meal_date)} · ${formatMealType(m.meal_type)}`,
            }))}
            triggerClassName="min-h-[38px] text-xs font-semibold"
            className="w-full sm:w-64"
          />
        ) : (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick deduct amount">
            {QUICK_AMOUNTS.map((amt) => (
              <button
                key={amt}
                type="button"
                aria-pressed={String(canteenAmount) === amt}
                onClick={() => setCanteenAmount(amt)}
                className={`pw-press min-h-[34px] rounded-full border px-3 text-xs font-bold tabular-nums ${
                  String(canteenAmount) === amt
                    ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                    : 'border-stone-200 bg-white text-stone-700 hover:border-emerald-400 hover:text-emerald-800'
                }`}
              >
                ₹{amt}
              </button>
            ))}
            <input
              id="canteen-amt"
              type="number"
              min="1"
              max="5000"
              step="1"
              aria-label="Custom canteen amount in rupees"
              value={canteenAmount}
              onChange={(e) => setCanteenAmount(e.target.value)}
              className="min-h-[34px] w-20 rounded-full border border-stone-200 bg-white px-3 text-center text-xs font-bold tabular-nums text-stone-900"
              placeholder="₹"
            />
          </div>
        )}
      </div>

      {isReconnecting && (
        <div
          role="status"
          aria-live="polite"
          className="mt-2 flex items-center gap-2 rounded-full border border-amber-500/35 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-900"
        >
          <span className="h-2 w-2 animate-pulse rounded-full bg-amber-600" aria-hidden="true" />
          Reconnecting… weak Wi-Fi or offline.
        </div>
      )}

      <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Payment-App Style Hero Viewfinder */}
        <div className="lg:col-span-7">
          <section
            aria-label="QR scanner viewfinder"
            className="relative h-[60svh] min-h-[360px] max-h-[560px] w-full overflow-hidden rounded-3xl bg-stone-950 shadow-md lg:h-[520px]"
          >
            {/* Native BarcodeDetector stream (full frame, 1.0x) */}
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`h-full w-full object-cover ${
                cameraEngine === 'native' && cameraActive ? 'block' : 'hidden'
              }`}
            />

            {/* html5-qrcode fallback container (no React children inside) */}
            <div
              id={FALLBACK_REGION_ID}
              className={`h-full w-full [&_#qr-shaded-region]:hidden [&_video]:h-full [&_video]:w-full [&_video]:object-cover ${
                cameraEngine === 'native' ? 'hidden' : 'block'
              }`}
            />

            {/* Only 2 minimal floating icon buttons at top corners: Flash & Gallery */}
            <button
              type="button"
              onClick={toggleTorch}
              disabled={!torchSupported}
              aria-label={torchOn ? 'Turn off flash' : 'Turn on flash'}
              className={`pw-press absolute left-3.5 top-3.5 z-20 inline-flex h-11 w-11 items-center justify-center rounded-full border backdrop-blur-md ${
                torchOn
                  ? 'border-amber-300 bg-amber-400 text-stone-950'
                  : torchSupported
                    ? 'border-white/25 bg-black/45 text-white hover:bg-black/65'
                    : 'border-white/15 bg-black/30 text-white/40'
              }`}
            >
              {torchOn ? <Flashlight className="h-5 w-5" /> : <FlashlightOff className="h-5 w-5" />}
            </button>

            <button
              type="button"
              disabled={photoBusy}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Upload QR from gallery"
              className="pw-press absolute right-3.5 top-3.5 z-20 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-black/45 text-white backdrop-blur-md hover:bg-black/65 disabled:opacity-50"
            >
              <ImagePlus className="h-5 w-5" />
            </button>

            {/* Centered payment-app scan box + dark translucent mask */}
            {cameraActive && !scanOverlay && (
              <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center">
                <div className="relative aspect-square w-[min(68vw,272px)] rounded-3xl shadow-[0_0_0_9999px_rgba(0,0,0,0.52)]">
                  <span className="absolute -left-0.5 -top-0.5 h-9 w-9 rounded-tl-3xl border-l-4 border-t-4 border-emerald-400" />
                  <span className="absolute -right-0.5 -top-0.5 h-9 w-9 rounded-tr-3xl border-r-4 border-t-4 border-emerald-400" />
                  <span className="absolute -bottom-0.5 -left-0.5 h-9 w-9 rounded-bl-3xl border-b-4 border-l-4 border-emerald-400" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-9 w-9 rounded-br-3xl border-b-4 border-r-4 border-emerald-400" />
                  <div className="absolute inset-x-4 inset-y-3 overflow-hidden">
                    <div className="pw-scan-laser h-0.5 w-full rounded-full bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_rgba(52,211,153,0.95)]" />
                  </div>
                </div>
                <p className="relative z-10 mt-5 rounded-full bg-black/45 px-3.5 py-1 text-xs font-medium text-white/90 backdrop-blur-sm">
                  {scanMode === 'canteen'
                    ? `Scan pass to deduct ₹${canteenAmount || '0'}`
                    : 'Point at any student or guest QR'}
                </p>
              </div>
            )}

            {/* Idle / Permission Prompt */}
            {!cameraActive && !scanOverlay && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 px-6 text-center">
                <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl border border-emerald-400/30 bg-emerald-500/10">
                  <Camera className="h-9 w-9 text-emerald-400" aria-hidden="true" />
                </div>
                <p className="text-sm font-semibold text-white">
                  {cameraStarting ? 'Opening rear camera…' : 'Ready to scan'}
                </p>
                {cameraError && (
                  <p className="max-w-xs text-xs leading-relaxed text-amber-200">{cameraError}</p>
                )}
                {!cameraStarting && (
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="pw-press inline-flex min-h-[42px] items-center gap-2 rounded-full bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      {cameraError ? 'Retry Camera' : 'Tap to Start Camera'}
                    </button>
                    {cameraError && (
                      <button
                        type="button"
                        disabled={photoBusy}
                        onClick={() => fileInputRef.current?.click()}
                        className="pw-press inline-flex min-h-[42px] items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white backdrop-blur-sm hover:bg-white/20 disabled:opacity-50"
                      >
                        <ImagePlus className="h-4 w-4" aria-hidden="true" />
                        Upload Photo
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Instant Green / Red Full-Viewfinder Feedback Overlay (auto-resets in 1.5s) */}
            {scanOverlay && (
              <div
                role={scanOverlay.tone === 'ok' ? 'status' : 'alert'}
                className={`animate-fade-in-up absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center text-white backdrop-blur-sm ${
                  scanOverlay.tone === 'ok' ? 'bg-emerald-600/85' : 'bg-rose-600/88'
                }`}
              >
                {scanOverlay.tone === 'ok' ? (
                  <CheckCircle2 className="h-16 w-16 text-white" aria-hidden="true" />
                ) : (
                  <XOctagon className="h-16 w-16 text-white" aria-hidden="true" />
                )}
                <p className="pw-heading mt-3 text-2xl font-extrabold leading-tight">
                  {scanOverlay.title}
                </p>
                {scanOverlay.studentId && (
                  <span className="mt-2 rounded-full bg-black/25 px-3 py-0.5 font-mono text-xs font-bold tracking-wider text-white">
                    {scanOverlay.studentId}
                  </span>
                )}
                {scanOverlay.subtitle && (
                  <p className="mt-1.5 text-sm font-medium text-white/95">{scanOverlay.subtitle}</p>
                )}
              </div>
            )}

            {/* Lightweight bottom trigger anchored inside viewfinder bottom */}
            <div className="absolute inset-x-0 bottom-4 z-20 flex justify-center px-4">
              <button
                type="button"
                onClick={() => setManualOpen(true)}
                className="pw-press inline-flex min-h-[42px] items-center gap-2 rounded-full border border-white/25 bg-black/55 px-5 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/75"
              >
                <KeyRound className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                Enter Pass Code
              </button>
            </div>
          </section>
        </div>

        {/* Desktop Side Info / Mobile Compact Last Result */}
        <div className="space-y-3 lg:col-span-5">
          {lastResult ? (
            <section
              role={lastResult.outcome === 'VERIFIED' ? 'status' : 'alert'}
              className={`rounded-2xl border p-4 shadow-xs ${
                lastResult.outcome === 'VERIFIED'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              <div className="flex items-start gap-3">
                {lastResult.outcome === 'VERIFIED' ? (
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" aria-hidden="true" />
                ) : (
                  <XOctagon className="mt-0.5 h-6 w-6 shrink-0 text-rose-600" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">
                    {lastResult.subject_name || (lastResult.outcome === 'VERIFIED' ? 'Verified' : 'Blocked')}
                    {lastResult.subject_student_id ? (
                      <span className="ml-2 rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-stone-800">
                        {lastResult.subject_student_id}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed">
                    {lastResult.outcome === 'OPTED_OUT_BLOCK' && lastResult.opted_out_at
                      ? `Opted out at ${formatTimestamp(lastResult.opted_out_at)} — cannot check in.`
                      : lastResult.outcome === 'DUPLICATE_SCAN' && lastResult.checked_in_at
                        ? `Already scanned at ${new Date(lastResult.checked_in_at).toLocaleTimeString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false,
                          })}.`
                        : cleanScanMessage(lastResult.message)}
                  </p>
                  {lastResult.walkinError && (
                    <p className="mt-1.5 text-xs font-semibold text-rose-700">
                      {lastResult.walkinError}
                    </p>
                  )}
                  {scanMode === 'hostel' &&
                    lastResult.outcome === 'OPTED_OUT_BLOCK' &&
                    lastResult.user_id && (
                      <button
                        type="button"
                        disabled={walkinBusy}
                        onClick={handleEmergencyWalkin}
                        className={`mt-2.5 min-h-[36px] px-3.5 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                      >
                        {walkinBusy
                          ? 'Processing…'
                          : `Emergency Walk-In (-${formatRupeesWhole(
                              selectedMeal?.credit_value_paise || 4500,
                            )})`}
                      </button>
                    )}
                </div>
              </div>
            </section>
          ) : (
            <section className="hidden rounded-2xl border border-dashed border-stone-300 bg-white/80 p-6 text-center lg:block">
              <QrCode className="mx-auto h-8 w-8 text-stone-400" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-stone-800">Ready for next student</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                Point the camera at any QR code. Feedback clears automatically after 1.5 seconds.
              </p>
            </section>
          )}

          {scanMode === 'hostel' && (
            <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                  Recent Scans
                </h2>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-emerald-800">
                  Scanned: {sessionCounts.scanned} / {sessionCounts.total}
                </span>
              </div>
              {recentScans.length === 0 ? (
                <p className="py-5 text-center text-xs text-stone-400">
                  No scans recorded in this session yet.
                </p>
              ) : (
                <ul className="pw-scrollbar mt-2 max-h-64 divide-y divide-stone-100 overflow-y-auto pr-1">
                  {recentScans.map((sc) => (
                    <li key={sc.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-stone-900">
                          {sc.name}
                          {sc.studentId ? (
                            <span className="ml-1.5 font-mono text-[10px] font-medium text-stone-500">
                              {sc.studentId}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-[11px] tabular-nums text-stone-500">
                          {formatTimestamp(sc.ts)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          sc.status === 'ok'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-rose-200 bg-rose-50 text-rose-700'
                        }`}
                      >
                        {sc.label}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {scanMode === 'canteen' && canteenLedger.length > 0 && (
            <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
              <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                Recent Canteen Scans
              </h2>
              <ul className="mt-2 divide-y divide-stone-100">
                {canteenLedger.slice(0, 6).map((tx) => {
                  const meta = CANTEEN_TX_LABELS[tx.tx_type] || { label: tx.tx_type };
                  return (
                    <li key={tx.id} className="flex items-center justify-between gap-2 py-2 text-xs">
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
            </section>
          )}
        </div>
      </div>

      {/* Lightweight Slide-Up Drawer for Manual Pass Code Entry (portaled above mobile nav) */}
      {manualOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4"
            onClick={() => setManualOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-drawer-title"
          >
            <form
              onSubmit={handleManualSubmit}
              onClick={(e) => e.stopPropagation()}
              className="animate-fade-in-up w-full max-w-md rounded-t-3xl bg-white p-5 pb-7 shadow-2xl sm:rounded-3xl sm:p-6"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 id="manual-drawer-title" className="pw-heading text-base font-bold text-stone-900">
                  Enter Pass Code
                </h2>
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  aria-label="Close pass code drawer"
                  className={`inline-flex h-9 w-9 items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p className="mt-1 text-xs text-stone-500">
                {scanMode === 'canteen'
                  ? 'Type the 4-digit one-time code below the Day Scholar QR (auto-rotates after payment).'
                  : 'Type the 4-digit pass code (meal, guest, or transfer) or Student ID.'}
              </p>
              <input
                ref={manualInputRef}
                id="manual-qr"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                placeholder={scanMode === 'canteen' ? 'e.g. 4827' : 'e.g. 4827 or HS-DEMO-01'}
                className="mt-3 min-h-[48px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 font-mono text-base font-bold uppercase tracking-[0.2em] text-stone-900 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-stone-400 focus:border-emerald-500 focus:bg-white focus:outline-none"
              />
              {scanMode === 'canteen' && (
                <input
                  type="text"
                  maxLength={120}
                  value={canteenNote}
                  onChange={(e) => setCanteenNote(e.target.value)}
                  placeholder="Order note (optional)"
                  className="mt-2 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-xs text-stone-900"
                />
              )}
              <button
                type="submit"
                disabled={verifying || !manualCode.trim() || (scanMode === 'hostel' && !mealId)}
                className={`mt-3 min-h-[46px] w-full text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {verifying
                  ? 'Checking…'
                  : scanMode === 'canteen'
                    ? `Deduct ₹${canteenAmount || '0'}`
                    : 'Verify Pass'}
              </button>
              {lastResult && (
                <p
                  role={lastResult.outcome === 'VERIFIED' ? 'status' : 'alert'}
                  className={`mt-3 rounded-xl px-3 py-2 text-xs font-semibold ${
                    lastResult.outcome === 'VERIFIED'
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-rose-50 text-rose-800'
                  }`}
                >
                  {lastResult.subject_name ? `${lastResult.subject_name} ` : ''}
                  {lastResult.subject_student_id ? `(${lastResult.subject_student_id}) — ` : ''}
                  {cleanScanMessage(lastResult.message)}
                </p>
              )}
            </form>
          </div>,
          document.body,
        )}
    </div>
  );
}
