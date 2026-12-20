import { useCallback, useEffect, useState } from 'react';
import { HeartPulse, Plus, Scale, ShieldAlert } from 'lucide-react';
import { api } from '../api';
import { ComplaintCard } from '../components/ComplaintCard';
import { EscalationContactsPanel } from '../components/EscalationContactsPanel';
import { StrictCharterSection } from '../components/StrictCharterSection';
import { WelfareCareSection } from '../components/WelfareCareSection';

export function ComplaintsPage({ token, user, onNotificationsChange }) {
  const isManager = user.role === 'manager';
  const [section, setSection] = useState('complaints');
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
      setNotice({
        tone: 'emerald',
        text: 'Complaint filed and mess manager notified. You can escalate to the Chief Warden or FS&CW Odisha portal anytime if unresolved.',
      });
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
    setNotice({ tone: 'emerald', text: 'Chief Warden escalation contacts updated.' });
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
    <div className={`mx-auto px-4 py-6 ${isManager ? 'max-w-6xl sm:px-6' : 'max-w-3xl'}`}>
      <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
        Complaints, Care &amp; Mess Rules
      </h1>
      <p className="mt-0.5 text-sm text-stone-600">
        Direct Chief Warden &amp; Odisha FS&amp;CW escalation, missed-meal care &amp; infirmary
        referrals, and strict mess accountability standards.
      </p>

      <div
        role="tablist"
        aria-label="Complaints and welfare sections"
        className="mt-4 flex flex-wrap gap-1.5 rounded-2xl border border-stone-200 bg-white p-1.5 shadow-xs"
      >
        {[
          { id: 'complaints', label: 'Complaints & Escalation', icon: ShieldAlert },
          { id: 'care', label: 'Missed Meal & Care', icon: HeartPulse },
          { id: 'rules', label: 'Strict Rules & Skip Stats', icon: Scale },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(tab.id)}
              className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors sm:text-sm ${
                active
                  ? 'bg-emerald-600 text-white'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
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
          className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
            notice.tone === 'emerald'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {notice.text}
        </p>
      )}

      {contacts && (
        <EscalationContactsPanel
          contacts={contacts}
          isManager={isManager}
          onSave={handleSaveContacts}
        />
      )}

      {!isManager && (
        <form
          onSubmit={handleSubmit}
          className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
        >
          <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <Plus className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            File a Mess Complaint
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cmp-cat" className="block text-xs font-medium text-stone-600">
                Category
              </label>
              <select
                id="cmp-cat"
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
              >
                <option value="food_quality">Food Quality</option>
                <option value="hygiene">Hygiene</option>
                <option value="quantity">Quantity</option>
                <option value="billing_refund">Billing / Refund</option>
                <option value="staff_behavior">Staff Behavior</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="cmp-sev" className="block text-xs font-medium text-stone-600">
                Severity
              </label>
              <select
                id="cmp-sev"
                value={form.severity}
                onChange={(e) => setForm((p) => ({ ...p, severity: e.target.value }))}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
              >
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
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
              className="mt-1 min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm"
            />
          </div>
          <div className="mt-3">
            <label htmlFor="cmp-desc" className="block text-xs font-medium text-stone-600">
              Description
            </label>
            <textarea
              id="cmp-desc"
              rows={3}
              required
              minLength={10}
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Describe the date, counter/meal, and issue clearly..."
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit Complaint'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="mt-6 h-40 animate-pulse rounded-2xl border border-stone-200 bg-white" />
      ) : complaints.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-10 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm text-stone-600">No complaints recorded yet.</p>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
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
                    ? 'Complaint marked resolved and student notified.'
                    : 'Complaint marked in review and student notified.',
                )
              }
              onEscalate={(id, payload) =>
                runAction(
                  id,
                  () => api.escalateComplaint(token, id, payload),
                  payload.target === 'fscw'
                    ? 'Escalated to FS&CW Odisha portal record. Use Copy Summary + food.odisha.gov.in to submit online.'
                    : 'Escalated to College Chief Warden. Use Call / Email Warden buttons above for direct follow-up.',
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
