import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  HeartPulse,
  Plus,
  XOctagon,
} from 'lucide-react';
import { api } from '../api';
import { EmergencyDoctorGuide } from './EmergencyDoctorGuide';
import { GlassChips } from './GlassControls';
import {
  CARE_REQUEST_KIND_LABELS,
  CARE_REQUEST_STATUS_META,
  formatRupeesFromPaise,
  formatTimestamp,
  rupeesStringToPaise,
} from '../format';

function badgeTone(tone) {
  if (tone === 'emerald') {
    return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800 backdrop-blur-sm';
  }
  if (tone === 'rose') {
    return 'border-rose-500/25 bg-rose-500/12 text-rose-700 backdrop-blur-sm';
  }
  return 'border-amber-500/25 bg-amber-500/12 text-amber-800 backdrop-blur-sm';
}

function CareRequestItem({ req, isManager, busy, onResolve }) {
  const [responseText, setResponseText] = useState(req.manager_response || '');
  const [compInput, setCompInput] = useState('45');
  const [localError, setLocalError] = useState('');
  const meta = CARE_REQUEST_STATUS_META[req.status] || { label: req.status, tone: 'amber' };
  const pending = req.status === 'pending';

  const trigger = (action) => {
    setLocalError('');
    if (responseText.trim().length < 3) {
      setLocalError('Please enter a short response (at least 3 characters).');
      return;
    }
    const payload = { action, manager_response: responseText.trim() };
    if (action === 'compensate') {
      const paise = rupeesStringToPaise(compInput);
      if (!paise) {
        setLocalError('Enter a valid compensation amount in rupees.');
        return;
      }
      payload.compensation_paise = paise;
    }
    onResolve(req.id, payload);
  };

  return (
    <article
      className={`rounded-2xl border bg-white p-5 shadow-xs ${
        req.needs_medical_assistance && pending
          ? 'border-rose-300 bg-rose-50/20'
          : 'border-stone-200'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-stone-900">
              {CARE_REQUEST_KIND_LABELS[req.request_kind] || req.request_kind}
            </h3>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${badgeTone(
                meta.tone,
              )}`}
            >
              {req.status === 'declined' ? (
                <XOctagon className="h-3.5 w-3.5" aria-hidden="true" />
              ) : pending ? (
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {meta.label}
            </span>
            {req.needs_medical_assistance && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                <HeartPulse className="h-3.5 w-3.5" aria-hidden="true" />
                Infirmary / First-Aid Requested
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-stone-600">
            {isManager ? `${req.student_name} · ` : ''}
            {formatTimestamp(req.created_at)}
            {req.needs_backup_food ? ' · Backup/light food requested' : ''}
          </p>
        </div>
        {req.compensation_paise != null && (
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold tabular-nums text-emerald-700">
            +{formatRupeesFromPaise(req.compensation_paise)} credited
          </span>
        )}
      </div>

      <p className="mt-3 text-sm leading-relaxed text-stone-700">{req.reason}</p>

      {req.manager_response && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900">
          <span className="font-semibold">Response:</span> {req.manager_response}
        </div>
      )}

      {localError && (
        <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
          {localError}
        </p>
      )}

      {isManager && pending && (
        <div className="mt-4 space-y-2.5 border-t border-stone-100 pt-4">
          <textarea
            aria-label={`Care response for request ${req.id}`}
            rows={2}
            value={responseText}
            onChange={(e) => setResponseText(e.target.value)}
            placeholder="Describe food arranged, infirmary referral, or compensation reason..."
            className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label htmlFor={`comp-${req.id}`} className="text-xs text-stone-600">
                Compensation (₹):
              </label>
              <input
                id={`comp-${req.id}`}
                type="text"
                value={compInput}
                onChange={(e) => setCompInput(e.target.value)}
                className="min-h-[40px] w-20 rounded-xl border border-stone-200 px-2 text-sm tabular-nums"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => trigger('decline')}
                className="min-h-[40px] rounded-full border border-rose-500/25 bg-rose-500/12 px-4 text-xs font-semibold text-rose-700 backdrop-blur-sm transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                Decline
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => trigger('compensate')}
                className="min-h-[40px] rounded-full border border-amber-500/25 bg-amber-500/12 px-4 text-xs font-semibold text-amber-800 backdrop-blur-sm transition hover:bg-amber-500/20 disabled:opacity-50"
              >
                Compensate Credit
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => trigger('fulfill')}
                className="min-h-[40px] rounded-full border border-emerald-500/25 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-800 backdrop-blur-sm transition hover:bg-emerald-500/25 disabled:opacity-50"
              >
                Arrange Food / Care
              </button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

export function WelfareCareSection({
  token,
  isManager,
  medicalGuide,
  contacts,
  onSaveContacts,
  onNotificationsChange,
}) {
  const formRef = useRef(null);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [form, setForm] = useState({
    requestKind: 'sick_care_meal',
    reason: '',
    needsBackupFood: true,
    needsMedicalAssistance: false,
  });
  const [submitting, setSubmitting] = useState(false);

  const handleQuickPoisoningReport = () => {
    setForm({
      requestKind: 'first_aid_referral',
      reason:
        'Suspected food poisoning symptoms after eating at the mess. Requesting urgent campus doctor / infirmary referral and hydration support.',
      needsBackupFood: true,
      needsMedicalAssistance: true,
    });
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const loadRequests = useCallback(async () => {
    try {
      setRequests(await api.getCareRequests(token));
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Failed to load care requests.' });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setNotice(null);
    setSubmitting(true);
    try {
      await api.createCareRequest(token, {
        request_kind: form.requestKind,
        reason: form.reason.trim(),
        needs_backup_food: form.needsBackupFood,
        needs_medical_assistance: form.needsMedicalAssistance,
      });
      setForm({
        requestKind: 'sick_care_meal',
        reason: '',
        needsBackupFood: true,
        needsMedicalAssistance: false,
      });
      setNotice({
        tone: 'emerald',
        text: 'Care request submitted. Mess manager has been alerted.',
      });
      await loadRequests();
      onNotificationsChange?.();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not submit care request.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolve = async (id, payload) => {
    setNotice(null);
    setBusyId(id);
    try {
      await api.resolveCareRequest(token, id, payload);
      setNotice({
        tone: 'emerald',
        text:
          payload.action === 'compensate'
            ? 'Shortage compensation credited to student wallet.'
            : payload.action === 'fulfill'
              ? 'Support marked arranged and student notified.'
              : 'Request declined and student notified.',
      });
      await loadRequests();
      onNotificationsChange?.();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not update request.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mt-6 space-y-5">
      <EmergencyDoctorGuide
        guide={medicalGuide}
        contacts={contacts}
        isManager={isManager}
        onSaveContacts={onSaveContacts}
        onQuickPoisoningReport={handleQuickPoisoningReport}
      />

      {notice && (
        <p
          role={notice.tone === 'rose' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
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
          ref={formRef}
          onSubmit={handleSubmit}
          className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
        >
          <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <Plus className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            Request Missed-Meal Backup or Sick-Care Support
          </h2>
          <p className="mt-0.5 text-xs text-stone-600">
            Followed all rules and still missed food, or unwell and need light food / infirmary
            referral? Submit a request below.
          </p>

          <div className="mt-4 space-y-3">
            <div>
              <p className="block text-xs font-medium text-stone-600">Support Type</p>
              <GlassChips
                ariaLabel="Care support type"
                value={form.requestKind}
                onChange={(val) => setForm((p) => ({ ...p, requestKind: val }))}
                options={[
                  { value: 'sick_care_meal', label: 'Sick-Care Meal' },
                  { value: 'first_aid_referral', label: 'Infirmary Referral' },
                  { value: 'food_shortage', label: 'Food Shortage' },
                  { value: 'late_arrival_valid', label: 'Late Return' },
                ]}
                className="mt-1.5"
              />
            </div>
            <div>
              <label htmlFor="care-reason" className="block text-xs font-medium text-stone-600">
                Explain Situation
              </label>
              <textarea
                id="care-reason"
                rows={3}
                required
                minLength={10}
                value={form.reason}
                onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
                placeholder="e.g. Stayed marked 'Eating' for lunch, arrived at 1:30 PM and food had finished; requesting backup meal or credit compensation."
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-stone-700">
              <label className="inline-flex min-h-[36px] items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.needsBackupFood}
                  onChange={(e) => setForm((p) => ({ ...p, needsBackupFood: e.target.checked }))}
                  className="h-4 w-4 accent-emerald-600"
                />
                Request backup / light sick-care food (khichdi, ORS, milk, fruit)
              </label>
              <label className="inline-flex min-h-[36px] items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.needsMedicalAssistance}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, needsMedicalAssistance: e.target.checked }))
                  }
                  className="h-4 w-4 accent-rose-600"
                />
                Need first-aid / college infirmary referral (urgent alert)
              </label>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] rounded-full bg-emerald-600 px-6 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Submit Care Request'}
              </button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-36 animate-pulse rounded-2xl border border-stone-200 bg-white" />
      ) : requests.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">
          No missed-meal or sick-care requests yet.
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map((req) => (
            <CareRequestItem
              key={req.id}
              req={req}
              isManager={isManager}
              busy={busyId === req.id}
              onResolve={handleResolve}
            />
          ))}
        </div>
      )}
    </div>
  );
}
