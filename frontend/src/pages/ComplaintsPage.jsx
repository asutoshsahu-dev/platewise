import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, HeartPulse, Plus, Scale, ShieldAlert } from 'lucide-react';
import { api } from '../api';
import { ComplaintCard } from '../components/ComplaintCard';
import { EscalationContactsPanel } from '../components/EscalationContactsPanel';
import { GlassChips, GlassSegmented, GlassSelect } from '../components/GlassControls';
import { StrictCharterSection } from '../components/StrictCharterSection';
import { WelfareCareSection } from '../components/WelfareCareSection';

const CATEGORY_OPTIONS = [
  { value: 'food_quality', label: 'Food Quality' },
  { value: 'hygiene', label: 'Hygiene' },
  { value: 'quantity', label: 'Quantity' },
  { value: 'billing_refund', label: 'Billing / Refund' },
  { value: 'staff_behavior', label: 'Staff Behavior' },
  { value: 'other', label: 'Other' },
];

const SEVERITY_CHIPS = [
  { value: 'normal', label: 'Normal', tone: 'emerald' },
  { value: 'high', label: 'High', tone: 'amber' },
  { value: 'urgent', label: 'Urgent', tone: 'rose' },
];

export function ComplaintsPage({ token, user, onNotificationsChange }) {
  const isManager = user.role === 'manager';
  const [section, setSection] = useState('complaints');
  const [showEscalation, setShowEscalation] = useState(isManager);
  const [contacts, setContacts] = useState(null);
  const [charter, setCharter] = useState(null);
  const [medicalGuide, setMedicalGuide] = useState(null);
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [form, setForm] = useState({
    category: 'food_quality',
    severity: 'normal',
    title: '',
    description: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [contactData, list, charterData, guideData] = await Promise.all([
        api.getComplaintContacts(token),
        api.getComplaints(token),
        api.getCharter(),
        api.getMedicalGuide(),
      ]);
      setContacts(contactData);
      setComplaints(list);
      setCharter(charterData);
      setMedicalGuide(guideData);
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Failed to load complaints.' });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setNotice(null);
    setSubmitting(true);
    try {
      await api.createComplaint(token, {
        category: form.category,
        severity: form.severity,
        title: form.title.trim(),
        description: form.description.trim(),
      });
      setForm({ category: 'food_quality', severity: 'normal', title: '', description: '' });
      setNotice({ tone: 'emerald', text: 'Complaint filed and mess team notified.' });
      await loadData();
      onNotificationsChange?.();
    } catch (err) {
      setNotice({ tone: 'rose', text: err.message || 'Could not submit complaint.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveContacts = async (payload) => {
    const updated = await api.updateComplaintContacts(token, payload);
    setContacts(updated);
    setNotice({ tone: 'emerald', text: 'Escalation contacts updated.' });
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
    <div className={`mx-auto px-4 py-6 pb-24 xl:pb-10 ${isManager ? 'max-w-6xl sm:px-6' : 'max-w-4xl'}`}>
      <div>
        <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
          Complaints &amp; Support
        </h1>
        <p className="mt-0.5 text-sm text-stone-600">
          Report food quality, hygiene, or service issues directly to the mess team.
        </p>
      </div>

      <div className="mt-4 overflow-x-auto pb-1">
        <GlassSegmented
          ariaLabel="Complaints and welfare sections"
          value={section}
          onChange={setSection}
          options={[
            { value: 'complaints', label: 'Complaints', icon: ShieldAlert },
            { value: 'care', label: 'Missed Meal & Care', icon: HeartPulse },
            { value: 'rules', label: 'Charter & Stats', icon: Scale },
          ]}
        />
      </div>

      {section === 'care' ? (
        <WelfareCareSection
          token={token}
          isManager={isManager}
          medicalGuide={medicalGuide}
          contacts={contacts}
          onSaveContacts={handleSaveContacts}
          onNotificationsChange={onNotificationsChange}
        />
      ) : section === 'rules' ? (
        <StrictCharterSection token={token} isManager={isManager} charter={charter} />
      ) : (
        <>
          {notice && (
            <p
              role={notice.tone === 'rose' ? 'alert' : 'status'}
              className={`mt-4 rounded-2xl border px-4 py-3 text-sm font-medium backdrop-blur-sm ${
                notice.tone === 'emerald'
                  ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-800'
                  : 'border-rose-500/25 bg-rose-500/12 text-rose-700'
              }`}
            >
              {notice.text}
            </p>
          )}

          {/* Complaint form right at the top above the fold */}
          {!isManager && (
            <form
              onSubmit={handleSubmit}
              className="mt-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
            >
              <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
                <Plus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                File a Mess Complaint
              </h2>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cmp-cat" className="block text-xs font-medium text-stone-600">
                    Category
                  </label>
                  <GlassSelect
                    id="cmp-cat"
                    ariaLabel="Complaint category"
                    value={form.category}
                    onChange={(val) => setForm((p) => ({ ...p, category: val }))}
                    options={CATEGORY_OPTIONS}
                    className="mt-1"
                  />
                </div>
                <div>
                  <p className="text-xs font-medium text-stone-600">Severity</p>
                  <GlassChips
                    ariaLabel="Complaint severity"
                    options={SEVERITY_CHIPS}
                    value={form.severity}
                    onChange={(val) => setForm((p) => ({ ...p, severity: val }))}
                    className="mt-1.5"
                  />
                </div>
              </div>
              <div className="mt-3">
                <label htmlFor="cmp-title" className="block text-xs font-medium text-stone-600">
                  Short Title
                </label>
                <input
                  id="cmp-title"
                  type="text"
                  required
                  minLength={3}
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g. Undercooked rice served at lunch"
                  className="mt-1 min-h-[44px] w-full rounded-2xl border border-stone-200/80 bg-white/75 px-3.5 text-sm backdrop-blur-md"
                />
              </div>
              <div className="mt-3">
                <label htmlFor="cmp-desc" className="block text-xs font-medium text-stone-600">
                  Details
                </label>
                <textarea
                  id="cmp-desc"
                  rows={3}
                  required
                  minLength={10}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Date, meal counter, and issue..."
                  className="mt-1 w-full rounded-2xl border border-stone-200/80 bg-white/75 px-3.5 py-2.5 text-sm backdrop-blur-md"
                />
              </div>
              <div className="mt-3 flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] rounded-full bg-emerald-600 px-6 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                >
                  {submitting ? 'Submitting...' : 'Submit Complaint'}
                </button>
              </div>
            </form>
          )}

          {/* Collapsible Escalation section placed cleanly below the form */}
          {contacts && (
            <div className="mt-5 overflow-hidden rounded-2xl border border-stone-200/80 bg-white/80 backdrop-blur-md">
              <button
                type="button"
                aria-expanded={showEscalation}
                onClick={() => setShowEscalation((v) => !v)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 px-5 py-3 text-left text-sm font-semibold text-stone-800 transition hover:bg-stone-50"
              >
                <span className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-rose-700" aria-hidden="true" />
                  <span>Unresolved after {contacts.escalation_hours}h?</span>
                  <span className="rounded-full border border-rose-500/25 bg-rose-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                    Escalate
                  </span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-stone-500 transition-transform ${
                    showEscalation ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              {showEscalation && (
                <div className="border-t border-stone-100 p-4">
                  <EscalationContactsPanel
                    contacts={contacts}
                    isManager={isManager}
                    onSave={handleSaveContacts}
                    compact
                  />
                </div>
              )}
            </div>
          )}

          {loading ? (
            <div className="mt-5 h-40 animate-pulse rounded-2xl border border-stone-200 bg-white" />
          ) : complaints.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-stone-200 bg-white p-10 text-center">
              <ShieldAlert className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
              <p className="mt-2 text-sm text-stone-600">No complaints yet.</p>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {complaints.map((complaint) => (
                <ComplaintCard
                  key={complaint.id}
                  complaint={complaint}
                  contacts={contacts}
                  isManager={isManager}
                  busy={busyId === complaint.id}
                  onRespond={(id, payload) =>
                    runAction(
                      id,
                      () => api.respondComplaint(token, id, payload),
                      payload.status === 'resolved'
                        ? 'Marked resolved and student notified.'
                        : 'Marked in review.',
                    )
                  }
                  onEscalate={(id, payload) =>
                    runAction(
                      id,
                      () => api.escalateComplaint(token, id, payload),
                      payload.target === 'fscw'
                        ? 'Escalated to FS&CW Odisha record.'
                        : 'Escalated to Chief Warden.',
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
