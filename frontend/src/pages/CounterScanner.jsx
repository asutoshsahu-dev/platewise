import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Html5Qrcode,
  Html5QrcodeScannerState,
  Html5QrcodeSupportedFormats,
} from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  KeyRound,
  QrCode,
  RefreshCw,
  ScanLine,
  Volume2,
  VolumeX,
  XOctagon,
  ZoomIn,
  ZoomOut,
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

function cleanScanMessage(msg) {
  return String(msg || '').replace(/^(INVALID_QR|PASS_FROZEN|REVOKED_PASS|USED_PASS|EXPIRED_PASS):\s*/i, '');
}

const FALLBACK_REGION_ID = 'platewise-qr-fallback-reader';
const FILE_DECODE_ID = 'platewise-qr-file-decoder';
const DUPLICATE_COOLDOWN_MS = 3000;

async function safeStopHtml5Instance(instance) {
  if (!instance) return;
  try {
    const state = typeof instance.getState === 'function' ? instance.getState() : null;
    const isActive =
      state === Html5QrcodeScannerState.SCANNING ||
      state === Html5QrcodeScannerState.PAUSED ||
      (state == null && Boolean(instance.isScanning));
    if (isActive) {
      await instance.stop();
    }
  } catch {
    // Ignore transition/stop errors during rapid toggle or React StrictMode cleanup.
  }
  try {
    instance.clear();
  } catch {
    // Ignore clear errors if DOM container already unmounted.
  }
}

function playScanFeedback(kind, soundEnabled) {
  try {
    if (navigator.vibrate) {
      navigator.vibrate(kind === 'ok' ? [60] : kind === 'warn' ? [50, 40, 50] : [110]);
    }
  } catch {
    // Haptics optional.
  }
  if (!soundEnabled) return;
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
      osc.frequency.setValueAtTime(1180, ctx.currentTime + 0.06);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.start();
      osc.stop(ctx.currentTime + 0.17);
    } else if (kind === 'warn') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      gain.gain.setValueAtTime(0.07, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.start();
      osc.stop(ctx.currentTime + 0.19);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(260, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.start();
      osc.stop(ctx.currentTime + 0.21);
    }
    window.setTimeout(() => ctx.close().catch(() => {}), 300);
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

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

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
  const [cameraEngine, setCameraEngine] = useState(''); // 'native' | 'zxing' | ''
  const [cameraError, setCameraError] = useState('');
  const [facingMode, setFacingMode] = useState('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [soundOn, setSoundOn] = useState(true);

  const [zoomRange, setZoomRange] = useState({ min: 1, max: 3, step: 0.1, native: false });
  const [zoomLevel, setZoomLevel] = useState(1);
  const [autoZoomEnabled, setAutoZoomEnabled] = useState(true);
  const [scanFlash, setScanFlash] = useState(''); // '' | 'ok' | 'warn' | 'err'
  const [scanOverlay, setScanOverlay] = useState(null); // { tone, title, subtitle }
  const [isReconnecting, setIsReconnecting] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  const [photoBusy, setPhotoBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState(null);
  const [scanSeq, setScanSeq] = useState(0);
  const [walkinBusy, setWalkinBusy] = useState(false);

  const mountedRef = useRef(true);
  const transitionLockRef = useRef(false);
  const startGenRef = useRef(0);
  const overlayTimerRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const trackRef = useRef(null);
  const detectTimerRef = useRef(null);
  const detectBusyRef = useRef(false);
  const html5QrRef = useRef(null);
  const fileInputRef = useRef(null);
  const manualInputRef = useRef(null);
  const lastScanRef = useRef({ code: '', ts: 0 });
  const lastZoomAdjustRef = useRef(0);
  const zoomRangeRef = useRef(zoomRange);
  const zoomLevelRef = useRef(zoomLevel);
  const autoZoomRef = useRef(autoZoomEnabled);
  const soundRef = useRef(soundOn);
  const modeRef = useRef(scanMode);
  const mealIdRef = useRef(mealId);
  const amountRef = useRef(canteenAmount);
  const noteRef = useRef(canteenNote);

  zoomRangeRef.current = zoomRange;
  zoomLevelRef.current = zoomLevel;
  autoZoomRef.current = autoZoomEnabled;
  soundRef.current = soundOn;
  modeRef.current = scanMode;
  mealIdRef.current = mealId;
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

  const applyZoom = useCallback(async (nextZoom) => {
    const range = zoomRangeRef.current;
    const clamped = Number(clamp(nextZoom, range.min, range.max).toFixed(1));
    setZoomLevel(clamped);
    zoomLevelRef.current = clamped;
    const track = trackRef.current;
    if (range.native && track && typeof track.applyConstraints === 'function') {
      try {
        await track.applyConstraints({ advanced: [{ zoom: clamped }] });
      } catch {
        // Fallback visual zoom still reflects clamped level.
      }
    }
  }, []);

  const clearOverlayTimer = useCallback(() => {
    if (overlayTimerRef.current) {
      window.clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = null;
    }
  }, []);

  const showTimedOverlay = useCallback(
    (tone, title, subtitle = '') => {
      clearOverlayTimer();
      setScanFlash(tone);
      setScanOverlay({ tone, title, subtitle });
      const delayMs = tone === 'ok' ? 1900 : 2500;
      overlayTimerRef.current = window.setTimeout(() => {
        if (!mountedRef.current) return;
        setScanFlash('');
        setScanOverlay(null);
      }, delayMs);
    },
    [clearOverlayTimer],
  );

  const stopCamera = useCallback(async ({ internal = false } = {}) => {
    if (!internal) {
      startGenRef.current += 1;
    }
    if (detectTimerRef.current) {
      window.clearInterval(detectTimerRef.current);
      detectTimerRef.current = null;
    }
    detectBusyRef.current = false;

    const instance = html5QrRef.current;
    html5QrRef.current = null;
    if (instance) {
      await safeStopHtml5Instance(instance);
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
      setZoomLevel(1);
      zoomLevelRef.current = 1;
      setZoomRange({ min: 1, max: 3, step: 0.1, native: false });
      setCameraEngine('');
      setCameraActive(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearOverlayTimer();
      void stopCamera();
    };
  }, [stopCamera, clearOverlayTimer]);

  const verifyPayload = useCallback(
    async (payload, { fromManual = false } = {}) => {
      const cleaned = String(payload || '').trim();
      if (!cleaned) return;

      if (modeRef.current === 'canteen') {
        const paise = rupeesStringToPaise(amountRef.current);
        if (!paise || paise < 100 || paise > 500000) {
          playScanFeedback('err', soundRef.current);
          showTimedOverlay('err', 'Invalid Amount', 'Enter ₹1 to ₹5,000');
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
          playScanFeedback('ok', soundRef.current);
          setIsReconnecting(false);
          showTimedOverlay(
            'ok',
            `${res.owner_name || 'Approved'}${res.owner_student_id ? ` · ${res.owner_student_id}` : ''}`,
            `Paid · Bal ${formatRupeesFromPaise(res.balance_after_paise)}`,
          );
          setResult({
            outcome: 'VERIFIED',
            allowed: true,
            subject_name: res.owner_name || 'Day Scholar',
            subject_student_id: res.owner_student_id || null,
            message: `${res.message} Remaining balance: ${formatRupeesFromPaise(res.balance_after_paise)}.`,
            checked_in_at: res.created_at,
          });
          setScanSeq((s) => s + 1);
          setCanteenNote('');
          await loadCanteenLedger();
        } catch (err) {
          const isNetErr = err?.name === 'TypeError' || /failed to fetch|network/i.test(String(err?.message || ''));
          if (isNetErr) setIsReconnecting(true);
          playScanFeedback('err', soundRef.current);
          showTimedOverlay(
            'err',
            isNetErr ? 'Reconnecting…' : 'Blocked',
            isNetErr ? 'Check Wi-Fi — pass not charged' : cleanScanMessage(err.message || 'Redemption failed'),
          );
          setResult({
            outcome: 'INVALID_QR',
            allowed: false,
            message: isNetErr
              ? 'Network dropped — reconnecting. Please verify again before handing items.'
              : err.message || 'Canteen pass redemption failed.',
          });
          setScanSeq((s) => s + 1);
        } finally {
          setVerifying(false);
          if (fromManual) {
            window.setTimeout(() => manualInputRef.current?.focus(), 0);
          }
        }
        return;
      }

      if (!mealIdRef.current) return;
      setVerifying(true);
      try {
        const res = await api.verifyCheckin(token, Number(mealIdRef.current), cleaned);
        setIsReconnecting(false);
        const identity = `${res.subject_name || 'Student'}${res.subject_student_id ? ` · ${res.subject_student_id}` : ''}`;
        if (res.outcome === 'VERIFIED') {
          playScanFeedback('ok', soundRef.current);
          showTimedOverlay('ok', identity, 'Plate Approved · Next');
        } else if (res.outcome === 'DUPLICATE_SCAN') {
          playScanFeedback('err', soundRef.current);
          showTimedOverlay('err', 'Already Scanned', identity);
        } else {
          playScanFeedback('err', soundRef.current);
          showTimedOverlay(
            'err',
            res.outcome === 'OPTED_OUT_BLOCK' ? 'Opted Out — Blocked' : 'Not Verified',
            identity,
          );
        }
        setResult(res);
        setScanSeq((s) => s + 1);
      } catch (err) {
        const isNetErr = err?.name === 'TypeError' || /failed to fetch|network/i.test(String(err?.message || ''));
        if (isNetErr) setIsReconnecting(true);
        playScanFeedback('err', soundRef.current);
        showTimedOverlay(
          'err',
          isNetErr ? 'Reconnecting…' : 'Not Verified',
          isNetErr ? 'Check Wi-Fi — scan did not finish' : cleanScanMessage(err.message || 'Invalid QR'),
        );
        setResult({
          outcome: 'INVALID_QR',
          allowed: false,
          message: isNetErr
            ? 'Network dropped — reconnecting. Wait a moment and scan again.'
            : err.message || 'Invalid QR code or pass number.',
        });
        setScanSeq((s) => s + 1);
      } finally {
        setVerifying(false);
        if (fromManual) {
          window.setTimeout(() => manualInputRef.current?.focus(), 0);
        }
      }
    },
    [token, loadCanteenLedger, showTimedOverlay],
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

  const configureTrackCapabilities = useCallback(async (track) => {
    trackRef.current = track;
    if (!track || typeof track.getCapabilities !== 'function') return;
    try {
      const caps = track.getCapabilities();
      if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }
      setTorchSupported(Boolean(caps.torch));
      if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number') {
        const min = caps.zoom.min;
        const max = Math.max(min, Math.min(caps.zoom.max, 5));
        const step = caps.zoom.step || 0.1;
        setZoomRange({ min, max, step, native: max > min });
        zoomRangeRef.current = { min, max, step, native: max > min };
        const settings = typeof track.getSettings === 'function' ? track.getSettings() : {};
        const initZoom = typeof settings.zoom === 'number' ? settings.zoom : min;
        setZoomLevel(Number(initZoom.toFixed(1)));
        zoomLevelRef.current = initZoom;
      } else {
        setZoomRange({ min: 1, max: 3, step: 0.1, native: false });
        zoomRangeRef.current = { min: 1, max: 3, step: 0.1, native: false };
      }
    } catch {
      // Some browsers omit capabilities.
    }
  }, []);

  const startCamera = useCallback(
    async (requestedFacing = facingMode) => {
      if (transitionLockRef.current) return;
      setCameraError('');
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setCameraError('Camera requires HTTPS. Use Upload Image or enter the Pass Number below.');
        return;
      }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setCameraError('Camera unavailable here. Use Upload Image or enter the Pass Number below.');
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
                facingMode: { ideal: requestedFacing },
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
          await configureTrackCapabilities(track);

          const videoEl = videoRef.current;
          if (videoEl) {
            videoEl.srcObject = stream;
            videoEl.setAttribute('playsinline', 'true');
            videoEl.setAttribute('webkit-playsinline', 'true');
            videoEl.muted = true;
            await videoEl.play().catch(() => {});
          }

          const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          detectTimerRef.current = window.setInterval(async () => {
            const v = videoRef.current;
            if (!v || v.readyState < 2 || detectBusyRef.current) return;
            detectBusyRef.current = true;
            try {
              const codes = await detector.detect(v);
              if (codes && codes.length > 0) {
                const best = codes.reduce((a, b) => {
                  const areaA = (a.boundingBox?.width || 0) * (a.boundingBox?.height || 0);
                  const areaB = (b.boundingBox?.width || 0) * (b.boundingBox?.height || 0);
                  return areaB > areaA ? b : a;
                });
                const vw = v.videoWidth || 1;
                const vh = v.videoHeight || 1;
                const box = best.boundingBox;
                if (autoZoomRef.current && box) {
                  const coverage = Math.max(box.width / vw, box.height / vh);
                  const now = Date.now();
                  const range = zoomRangeRef.current;
                  if (
                    coverage > 0 &&
                    coverage < 0.34 &&
                    now - lastZoomAdjustRef.current > 450 &&
                    zoomLevelRef.current < range.max
                  ) {
                    lastZoomAdjustRef.current = now;
                    const factor = clamp(0.46 / coverage, 1.25, 2.0);
                    void applyZoom(zoomLevelRef.current * factor);
                  }
                }
                if (best.rawValue) {
                  handleDecodedValue(best.rawValue);
                }
              }
            } catch {
              // Ignore transient frame errors.
            } finally {
              detectBusyRef.current = false;
            }
          }, 120);

          setCameraEngine('native');
          setCameraActive(true);
        } else {
          const instance = new Html5Qrcode(FALLBACK_REGION_ID, {
            experimentalFeatures: { useBarCodeDetectorIfSupported: true },
            formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
            verbose: false,
          });
          html5QrRef.current = instance;

          const config = {
            fps: 15,
            qrbox: (w, h) => {
              const size = Math.min(240, Math.max(150, Math.min(w, h) - 20));
              return { width: size, height: size };
            },
            videoConstraints: {
              facingMode: { ideal: requestedFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            disableFlip: false,
          };

          if (
            typeof instance.getState === 'function' &&
            instance.getState() !== Html5QrcodeScannerState.NOT_STARTED
          ) {
            await safeStopHtml5Instance(instance);
          }

          try {
            await instance.start(
              { facingMode: requestedFacing },
              config,
              (text) => handleDecodedValue(text),
              () => {},
            );
          } catch (firstErr) {
            if (firstErr?.name === 'NotAllowedError') throw firstErr;
            if (isStale()) {
              await safeStopHtml5Instance(instance);
              return;
            }
            const cams = await Html5Qrcode.getCameras().catch(() => []);
            if (!cams.length) throw firstErr;
            const target =
              requestedFacing === 'user'
                ? cams.find((c) => /front|user/i.test(c.label || '')) || cams[0]
                : cams.find((c) => /back|rear|environment/i.test(c.label || '')) || cams[cams.length - 1];
            await safeStopHtml5Instance(instance);
            const fallbackInstance = new Html5Qrcode(FALLBACK_REGION_ID, {
              experimentalFeatures: { useBarCodeDetectorIfSupported: true },
              formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
              verbose: false,
            });
            html5QrRef.current = fallbackInstance;
            await fallbackInstance.start(
              target.id,
              { fps: config.fps, qrbox: config.qrbox, disableFlip: false },
              (text) => handleDecodedValue(text),
              () => {},
            );
          }

          if (isStale()) {
            const staleInstance = html5QrRef.current;
            html5QrRef.current = null;
            await safeStopHtml5Instance(staleInstance);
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
            if (track) await configureTrackCapabilities(track);
          }
          setCameraEngine('zxing');
          setCameraActive(true);
        }

        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        if (!isStale()) {
          const videoInputs = devices.filter((d) => d.kind === 'videoinput');
          setHasMultipleCameras(videoInputs.length > 1);
        }
      } catch (err) {
        await stopCamera({ internal: true });
        if (isStale()) return;
        const errName = err?.name || '';
        const errText = String(err?.message || err || '');
        if (errName === 'NotAllowedError' || /permission|denied/i.test(errText)) {
          setCameraError(
            'Camera permission denied. Allow camera access in browser settings, upload a photo, or type the Pass Number below.',
          );
        } else if (errName === 'NotReadableError' || /in use|readable/i.test(errText)) {
          setCameraError('Camera is busy in another app. Close it and retry, or enter the Pass Number below.');
        } else if (errName === 'NotFoundError' || /no camera|device not found/i.test(errText)) {
          setCameraError('No camera found. Upload a QR photo or enter the Pass Number below.');
        } else {
          setCameraError(errText || 'Could not start camera. Upload a photo or enter the Pass Number below.');
        }
      } finally {
        transitionLockRef.current = false;
        if (mountedRef.current) {
          setCameraStarting(false);
        }
      }
    },
    [facingMode, stopCamera, configureTrackCapabilities, applyZoom, handleDecodedValue],
  );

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

  const handleFlipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) {
      void startCamera(next);
    }
  };

  const handleTapRefocus = async () => {
    const track = trackRef.current;
    if (!track || typeof track.applyConstraints !== 'function') return;
    try {
      const caps = track.getCapabilities?.() || {};
      if (Array.isArray(caps.focusMode)) {
        const mode = caps.focusMode.includes('continuous') ? 'continuous' : caps.focusMode[0];
        if (mode) await track.applyConstraints({ advanced: [{ focusMode: mode }] });
      }
    } catch {
      // Optional refocus.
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
      let decoded = '';
      if (await hasNativeQrDetector()) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const bitmap = await createImageBitmap(file);
        const found = await detector.detect(bitmap).catch(() => []);
        bitmap.close?.();
        decoded = found?.[0]?.rawValue || '';
      }

      if (!decoded) {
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
            // Ignore clear error.
          }
        }
      }

      if (!decoded) throw new Error('No QR found');
      await verifyPayload(decoded);
    } catch {
      playScanFeedback('err', soundRef.current);
      setCameraError(
        'Could not read a QR from that image. Try cropping closer or type the Pass Number shown below the QR.',
      );
      manualInputRef.current?.focus();
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleManualSubmit = async (event) => {
    event.preventDefault();
    const value = manualCode.trim().toUpperCase();
    if (!value) {
      manualInputRef.current?.focus();
      return;
    }
    setManualCode('');
    await verifyPayload(value, { fromManual: true });
  };

  const handleEmergencyWalkin = async () => {
    if (!result?.user_id || !mealId) return;
    setWalkinBusy(true);
    try {
      const res = await api.emergencyWalkin(token, Number(mealId), result.user_id);
      playScanFeedback('ok', soundRef.current);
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
  const frameColor =
    scanFlash === 'ok'
      ? 'border-emerald-400'
      : scanFlash === 'warn'
        ? 'border-amber-400'
        : scanFlash === 'err'
          ? 'border-rose-400'
          : 'border-emerald-400/90';

  const cssVideoZoom = !zoomRange.native && zoomLevel > 1 ? `scale(${zoomLevel})` : 'none';
  const zoomMid = Number(((zoomRange.min + zoomRange.max) / 2).toFixed(1));

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      {/* Hidden scratch node used solely for photo file decoding */}
      <div id={FILE_DECODE_ID} className="hidden" aria-hidden="true" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        aria-label="Upload QR photo or screenshot"
        onChange={handleScanPhoto}
        className="hidden"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Counter QR Scanner
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {scanMode === 'canteen'
              ? 'Scan Day Scholar passes or enter CP- / CS- codes.'
              : 'Scan meal QRs, guest passes, or enter the Pass Number.'}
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
            lastScanRef.current = { code: '', ts: 0 };
          }}
          options={[
            { value: 'hostel', label: 'Hostel Meal QR', mobileLabel: 'Hostel QR' },
            { value: 'canteen', label: 'Canteen QR Pass', mobileLabel: 'Canteen Pass' },
          ]}
        />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
        {isReconnecting && (
          <div
            role="status"
            aria-live="polite"
            className="animate-fade-in-up flex items-center gap-2 rounded-2xl border border-amber-500/35 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 lg:col-span-12"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-amber-600" aria-hidden="true" />
            Reconnecting… Weak Wi-Fi or offline. Avoid rejecting passes until connection returns.
          </div>
        )}
        {/* Left: Compact Session Bar + Traditional Viewfinder + Pass Number Fallback */}
        <div className="space-y-4 lg:col-span-7">
          {scanMode === 'hostel' ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
              <label htmlFor="scanner-meal" className="block text-xs font-semibold uppercase tracking-wider text-stone-500">
                Active Meal Session
              </label>
              <GlassSelect
                id="scanner-meal"
                ariaLabel="Active meal session"
                value={String(mealId ?? '')}
                onChange={(val) => {
                  setMealId(Number(val));
                  setResult(null);
                  lastScanRef.current = { code: '', ts: 0 };
                }}
                options={meals.slice(0, 30).map((m) => ({
                  value: String(m.id),
                  label: `${formatShortDate(m.meal_date)} · ${formatMealType(m.meal_type)}`,
                }))}
                className="mt-1.5"
              />
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                  Quick Deduct (Day Scholar)
                </p>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick deduct presets">
                  {['20', '40', '60', '100'].map((amt) => {
                    const active = String(canteenAmount) === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setCanteenAmount(amt)}
                        className={`pw-press min-h-[34px] rounded-full border px-3 text-xs font-bold tabular-nums ${
                          active
                            ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                            : 'border-stone-200 bg-stone-50 text-stone-700 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800'
                        }`}
                      >
                        ₹{amt}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="canteen-amt" className="block text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Custom (₹)
                  </label>
                  <input
                    id="canteen-amt"
                    type="number"
                    min="1"
                    max="5000"
                    step="1"
                    value={canteenAmount}
                    onChange={(e) => setCanteenAmount(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums text-stone-900"
                  />
                </div>
                <div>
                  <label htmlFor="canteen-note" className="block text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Order Note
                  </label>
                  <input
                    id="canteen-note"
                    type="text"
                    maxLength={120}
                    value={canteenNote}
                    onChange={(e) => setCanteenNote(e.target.value)}
                    placeholder="Optional item"
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Traditional Scanner Viewfinder */}
          <section
            aria-label="QR camera viewfinder"
            className="relative overflow-hidden rounded-3xl border border-stone-800 bg-stone-950 shadow-sm"
          >
            <div
              onClick={() => cameraActive && handleTapRefocus()}
              className={`relative w-full overflow-hidden bg-stone-950 ${
                cameraActive
                  ? 'aspect-[4/3] max-h-[420px] min-h-[290px] sm:aspect-[16/10]'
                  : 'min-h-[230px] sm:min-h-[270px]'
              }`}
            >
              {/* Native BarcodeDetector video surface */}
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                style={{ transform: cssVideoZoom, transformOrigin: 'center center' }}
                className={`h-full w-full object-cover transition-transform duration-200 ${
                  cameraEngine === 'native' && cameraActive ? 'block' : 'hidden'
                }`}
              />

              {/* html5-qrcode fallback container (kept free of React children) */}
              <div
                id={FALLBACK_REGION_ID}
                style={{ transform: cssVideoZoom, transformOrigin: 'center center' }}
                className={`h-full w-full transition-transform duration-200 [&_#qr-shaded-region]:hidden [&_video]:h-full [&_video]:w-full [&_video]:object-cover ${
                  cameraEngine === 'native' ? 'hidden' : 'block'
                }`}
              />

              {/* Idle / Starting state */}
              {!cameraActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3.5 bg-gradient-to-b from-stone-900 to-stone-950 px-5 py-6 text-center">
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 sm:h-20 sm:w-20">
                    <ScanLine className="h-8 w-8 text-emerald-400 sm:h-9 sm:w-9" aria-hidden="true" />
                    <span className="absolute -left-1 -top-1 h-4 w-4 rounded-tl-lg border-l-2 border-t-2 border-emerald-400" />
                    <span className="absolute -right-1 -top-1 h-4 w-4 rounded-tr-lg border-r-2 border-t-2 border-emerald-400" />
                    <span className="absolute -bottom-1 -left-1 h-4 w-4 rounded-bl-lg border-b-2 border-l-2 border-emerald-400" />
                    <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-br-lg border-b-2 border-r-2 border-emerald-400" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-stone-100">
                      {cameraStarting ? 'Opening camera...' : 'Point camera at any PlateWise QR'}
                    </p>
                    <p className="mt-1 text-xs text-stone-400">
                      Auto-focuses &amp; auto-zooms automatically on mobile browsers.
                    </p>
                  </div>
                  <div className="flex w-full max-w-xs flex-row items-center justify-center gap-2 sm:max-w-none sm:w-auto">
                    <button
                      type="button"
                      disabled={cameraStarting || photoBusy}
                      onClick={() => void startCamera(facingMode)}
                      className="pw-press inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white shadow-xs hover:bg-emerald-500 disabled:opacity-60 sm:flex-none sm:px-5 sm:text-sm"
                    >
                      <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {cameraStarting ? 'Starting...' : 'Start Camera'}
                    </button>
                    <button
                      type="button"
                      disabled={photoBusy || cameraStarting}
                      onClick={() => fileInputRef.current?.click()}
                      className="pw-press inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-stone-700 bg-stone-800 px-3.5 text-xs font-semibold text-stone-100 hover:bg-stone-700 disabled:opacity-60 sm:flex-none sm:px-4 sm:text-sm"
                    >
                      <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {photoBusy ? 'Reading...' : 'Upload Photo'}
                    </button>
                  </div>
                </div>
              )}

              {/* Active Viewfinder Overlay: Corner brackets + animated laser + floating controls */}
              {cameraActive && (
                <>
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div
                      className={`relative h-[240px] w-[240px] max-h-[82%] max-w-[82%] rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.42)] transition-colors duration-200 ${
                        scanFlash === 'ok'
                          ? 'ring-2 ring-emerald-400/80'
                          : scanFlash === 'warn'
                            ? 'ring-2 ring-amber-400/80'
                            : scanFlash === 'err'
                              ? 'ring-2 ring-rose-400/80'
                              : ''
                      }`}
                    >
                      <span className={`absolute left-0 top-0 h-8 w-8 rounded-tl-2xl border-l-4 border-t-4 ${frameColor}`} />
                      <span className={`absolute right-0 top-0 h-8 w-8 rounded-tr-2xl border-r-4 border-t-4 ${frameColor}`} />
                      <span className={`absolute bottom-0 left-0 h-8 w-8 rounded-bl-2xl border-b-4 border-l-4 ${frameColor}`} />
                      <span className={`absolute bottom-0 right-0 h-8 w-8 rounded-br-2xl border-b-4 border-r-4 ${frameColor}`} />
                      <div className="absolute inset-x-3 inset-y-2 overflow-hidden">
                        <div className="pw-scan-laser h-0.5 w-full rounded-full bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_rgba(52,211,153,0.9)]" />
                      </div>
                    </div>
                  </div>

                  {/* Instant Continuous Queue Status Overlay (auto-resets for next student) */}
                  {scanOverlay && (
                    <div
                      role={scanOverlay.tone === 'ok' ? 'status' : 'alert'}
                      className={`pointer-events-none absolute inset-0 flex items-center justify-center p-4 backdrop-blur-[2px] transition-opacity duration-200 ${
                        scanOverlay.tone === 'ok'
                          ? 'bg-emerald-950/65'
                          : scanOverlay.tone === 'warn'
                            ? 'bg-amber-950/70'
                            : 'bg-rose-950/70'
                      }`}
                    >
                      <div className="animate-fade-in-up flex max-w-xs flex-col items-center rounded-3xl border border-white/20 bg-black/50 px-6 py-4 text-center text-white shadow-xl">
                        {scanOverlay.tone === 'ok' ? (
                          <CheckCircle2 className="h-12 w-12 text-emerald-400" aria-hidden="true" />
                        ) : scanOverlay.tone === 'warn' ? (
                          <AlertTriangle className="h-12 w-12 text-amber-400" aria-hidden="true" />
                        ) : (
                          <XOctagon className="h-12 w-12 text-rose-400" aria-hidden="true" />
                        )}
                        <p className="pw-heading mt-2 text-lg font-bold leading-tight">
                          {scanOverlay.title}
                        </p>
                        {scanOverlay.subtitle && (
                          <p className="mt-1 text-xs font-medium text-white/85">
                            {scanOverlay.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Top floating HUD */}
                  <div
                    className="absolute inset-x-3 top-3 flex items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {cameraEngine === 'native' ? (
                      <button
                        type="button"
                        onClick={() => setAutoZoomEnabled((v) => !v)}
                        className={`pw-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold backdrop-blur-md ${
                          autoZoomEnabled
                            ? 'border-emerald-400/40 bg-emerald-950/75 text-emerald-200'
                            : 'border-white/20 bg-black/55 text-stone-200'
                        }`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                        {autoZoomEnabled ? 'Auto-Zoom ON' : 'Auto-Zoom OFF'}
                      </button>
                    ) : (
                      <span className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-950/75 px-3 text-[11px] font-semibold text-emerald-200 backdrop-blur-md">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                        Live · Tap to Focus
                      </span>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSoundOn((v) => !v)}
                        aria-label={soundOn ? 'Mute scan beep' : 'Enable scan beep'}
                        className="pw-press inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md hover:bg-black/75"
                      >
                        {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-stone-400" />}
                      </button>
                      {torchSupported && (
                        <button
                          type="button"
                          onClick={toggleTorch}
                          aria-label={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
                          className={`pw-press inline-flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md ${
                            torchOn
                              ? 'border-amber-300 bg-amber-500/80 text-stone-950'
                              : 'border-white/20 bg-black/55 text-white hover:bg-black/75'
                          }`}
                        >
                          {torchOn ? <Flashlight className="h-4 w-4" /> : <FlashlightOff className="h-4 w-4" />}
                        </button>
                      )}
                      {hasMultipleCameras && (
                        <button
                          type="button"
                          onClick={handleFlipCamera}
                          aria-label="Switch camera"
                          className="pw-press inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md hover:bg-black/75"
                        >
                          <RefreshCw className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void stopCamera()}
                        aria-label="Stop camera"
                        className="pw-press inline-flex h-9 items-center gap-1 rounded-full border border-rose-400/40 bg-rose-950/75 px-3 text-xs font-semibold text-rose-100 backdrop-blur-md hover:bg-rose-800/80"
                      >
                        <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
                        Stop
                      </button>
                    </div>
                  </div>

                  {/* Bottom floating Zoom + Photo HUD */}
                  <div
                    className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex flex-1 items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-2.5 py-1.5 backdrop-blur-md">
                      <button
                        type="button"
                        onClick={() => void applyZoom(zoomLevel - 0.5)}
                        aria-label="Zoom out"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-stone-200 hover:bg-white/15"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="range"
                        aria-label="Camera zoom"
                        min={zoomRange.min}
                        max={zoomRange.max}
                        step={zoomRange.step}
                        value={zoomLevel}
                        onChange={(e) => void applyZoom(Number(e.target.value))}
                        className="h-1.5 w-20 flex-1 cursor-pointer accent-emerald-400 sm:w-28"
                      />
                      <button
                        type="button"
                        onClick={() => void applyZoom(zoomLevel + 0.5)}
                        aria-label="Zoom in"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-stone-200 hover:bg-white/15"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                      <div className="hidden items-center gap-1 sm:flex">
                        {[zoomRange.min, zoomMid, zoomRange.max].map((z) => (
                          <button
                            key={z}
                            type="button"
                            onClick={() => void applyZoom(z)}
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                              Math.abs(zoomLevel - z) < 0.15
                                ? 'bg-emerald-500 text-stone-950'
                                : 'text-stone-300 hover:bg-white/15'
                            }`}
                          >
                            {z.toFixed(1).replace(/\.0$/, '')}×
                          </button>
                        ))}
                      </div>
                      <span className="min-w-[30px] text-right font-mono text-[11px] font-bold tabular-nums text-emerald-300 sm:hidden">
                        {zoomLevel.toFixed(1)}×
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={photoBusy}
                      onClick={() => fileInputRef.current?.click()}
                      className="pw-press inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-white/20 bg-black/60 px-3 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/80"
                    >
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Photo
                    </button>
                  </div>
                </>
              )}
            </div>

            {cameraError && (
              <div
                role="alert"
                className="border-t border-amber-500/30 bg-amber-950/80 px-4 py-2.5 text-xs text-amber-100"
              >
                {cameraError}
              </div>
            )}
          </section>

          {/* Fallback Pass Number / Student ID Input directly below Scanner */}
          <form
            onSubmit={handleManualSubmit}
            className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <label htmlFor="manual-qr" className="text-sm font-semibold text-stone-900">
                QR not working? Enter Pass Number or Code
              </label>
            </div>
            <p className="mt-1 text-xs text-stone-500">
              {scanMode === 'canteen'
                ? 'Type the short CP-... pass number shown under the Day Scholar QR, or a CS-... share code.'
                : 'Type the short PM-... pass number under the QR, a GP- guest code, MT- transfer, or Student ID (e.g. HS-2026-001).'}
            </p>
            <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
              <input
                ref={manualInputRef}
                id="manual-qr"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                placeholder={
                  scanMode === 'canteen'
                    ? 'e.g. CP-3-8N2R5X or CS-...'
                    : 'e.g. PM-4-K7R9M2 or HS-2026-001'
                }
                className="min-h-[48px] flex-1 rounded-xl border border-stone-300 bg-stone-50/60 px-3.5 font-mono text-sm font-semibold uppercase tracking-wide text-stone-900 placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-stone-400 focus:bg-white"
              />
              <button
                type="submit"
                disabled={verifying || !manualCode.trim() || (scanMode === 'hostel' && !mealId)}
                className={`min-h-[48px] shrink-0 px-6 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                {verifying
                  ? 'Checking...'
                  : scanMode === 'canteen'
                    ? `Charge ₹${canteenAmount || '0'}`
                    : 'Verify Pass'}
              </button>
            </div>
          </form>
        </div>

        {/* Right: Instant Verification Result + Recent Canteen Transactions */}
        <div className="space-y-4 lg:col-span-5">
          {result ? (
            <section
              key={`${scanSeq}-${result.outcome}`}
              role={result.outcome === 'VERIFIED' ? 'status' : 'alert'}
              className={`rounded-2xl border p-5 shadow-xs ${
                result.outcome === 'VERIFIED'
                  ? 'pw-scan-verified border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'pw-scan-blocked border-rose-300 bg-rose-50 text-rose-800'
              }`}
            >
              <div className="flex items-start gap-3.5">
                {result.outcome === 'VERIFIED' ? (
                  <CheckCircle2 className="mt-0.5 h-8 w-8 shrink-0 text-emerald-600" aria-hidden="true" />
                ) : (
                  <XOctagon className="mt-0.5 h-8 w-8 shrink-0 text-rose-600" aria-hidden="true" />
                )}

                <div className="min-w-0 flex-1">
                  <p className="pw-heading text-lg font-bold">
                    {result.outcome === 'VERIFIED'
                      ? `${result.subject_name || 'Guest'} — ${scanMode === 'canteen' ? 'Payment Approved' : 'Plate Approved'}`
                      : result.outcome === 'OPTED_OUT_BLOCK'
                        ? `Blocked: ${result.subject_name || 'Student'} Opted Out`
                        : result.outcome === 'DUPLICATE_SCAN'
                          ? 'Already Scanned'
                          : 'Not Verified'}
                  </p>
                  {(result.subject_name || result.subject_student_id) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {result.subject_name && (
                        <span className="text-xs font-bold text-stone-900">{result.subject_name}</span>
                      )}
                      {result.subject_student_id && (
                        <span className="rounded-full border border-stone-300/80 bg-white px-2.5 py-0.5 font-mono text-xs font-bold text-stone-800">
                          {result.subject_student_id}
                        </span>
                      )}
                    </div>
                  )}
                  <p className="mt-1 text-sm">
                    {result.outcome === 'OPTED_OUT_BLOCK' && result.opted_out_at
                      ? `Opted out at ${formatTimestamp(result.opted_out_at)} — cannot check in.`
                      : result.outcome === 'DUPLICATE_SCAN' && result.checked_in_at
                        ? `Already scanned at ${new Date(result.checked_in_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })} (${formatTimestamp(result.checked_in_at)}).`
                        : cleanScanMessage(result.message)}
                  </p>

                  {result.walkinError && (
                    <p className="mt-2 text-xs font-semibold text-rose-700">{result.walkinError}</p>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {scanMode === 'hostel' && result.outcome === 'OPTED_OUT_BLOCK' && result.user_id && (
                      <button
                        type="button"
                        disabled={walkinBusy}
                        onClick={handleEmergencyWalkin}
                        className={`min-h-[38px] px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                      >
                        {walkinBusy
                          ? 'Processing...'
                          : `Emergency Walk-In (-${formatRupeesWhole(
                              selectedMeal?.credit_value_paise || 4500,
                            )})`}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setResult(null);
                        lastScanRef.current = { code: '', ts: 0 };
                      }}
                      className={`min-h-[38px] px-4 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
                    >
                      Scan Next
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <section className="rounded-2xl border border-dashed border-stone-300 bg-white/80 p-6 text-center">
              <QrCode className="mx-auto h-9 w-9 text-stone-400" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-stone-800">Ready to verify</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                Scan a live QR, upload a screenshot, or type the student&apos;s Pass Number to see
                instant green, amber, or red check-in status.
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
