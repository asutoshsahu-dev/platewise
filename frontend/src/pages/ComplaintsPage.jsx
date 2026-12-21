import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, HeartPulse, Plus, RefreshCw, Scale, ShieldAlert } from 'lucide-react';
import { api } from '../api';
import { Collapsible } from '../components/Collapsible';
import { ComplaintCard } from '../components/ComplaintCard';
import { EscalationContactsPanel } from '../components/EscalationContactsPanel';
import {
  GLASS_NEUTRAL_BTN_CLS,
  GlassChips,
  GlassSegmented,
  GlassSelect,
  SEMANTIC_GREEN_SUBMIT_CLS,
} from '../components/GlassControls';
import { ListCardsSkeleton } from '../components/Skeletons';
import { StrictCharterSection } from '../components/StrictCharterSection';
import { WelfareCareSection } from '../components/WelfareCareSection';
import { useToast } from '../context/ToastContext';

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

const STATUS_FILTER_CHIPS = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Active', tone: 'amber' },
  { value: 'overdue', label: 'Escalated', tone: 'rose' },
  { value: 'resolved', label: 'Resolved', tone: 'emerald' },
];

export function ComplaintsPage({
  token,
  user,
  sectionParam = '',
  onSectionChange,
  onNotificationsChange,
}) {
  const { showToast } = useToast();
  const isManager = user.role === 'manager';
  const [section, setSection] = useState(
    ['complaints', 'care', 'rules'].includes(sectionParam) ? sectionParam : 'complaints',
  );
  const [statusFilter, setStatusFilter] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [showEscalation, setShowEscalation] = useState(isManager);
  const [contacts, setContacts] = useState(null);
  const [charter, setCharter] = useState(null);
  const [medicalGuide, setMedicalGuide] = useState(null);
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [form, setForm] = useState({
    category: 'food_quality',
    severity: 'normal',
    title: '',
    description: '',
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (['complaints', 'care', 'rules'].includes(sectionParam)) {
      setSection(sectionParam);
    }
  }, [sectionParam]);

  const changeSection = (next) => {
    setSection(next);
    onSectionChange?.(next);
  };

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
      if (!isManager && list.length === 0) {
        setShowForm(true);
      }
      setCharter(charterData);
      setMedicalGuide(guideData);
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Failed to load complaints.' });
    } finally {
      setLoading(false);
    }
  }, [token, isManager, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      await api.createComplaint(token, {
        category: form.category,
        severity: form.severity,
        title: form.title.trim(),
        description: form.description.trim(),
      });
      setForm({ category: 'food_quality', severity: 'normal', title: '', description: '' });
      setShowForm(false);
      showToast({ tone: 'emerald', text: 'Complaint filed and mess team notified.' });
      await loadData();
      onNotificationsChange?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Could not submit complaint.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveContacts = async (payload) => {
    const updated = await api.updateComplaintContacts(token, payload);
    setContacts(updated);
    showToast({ tone: 'emerald', text: 'Escalation contacts updated.' });
  };

  const runAction = async (id, fn, successText) => {
    setBusyId(id);
    try {
      await fn();
      showToast({ tone: 'emerald', text: successText });
      await loadData();
      onNotificationsChange?.();
    } catch (err) {
      showToast({ tone: 'rose', text: err.message || 'Action failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const filteredComplaints = complaints.filter((c) => {
    if (statusFilter === 'open') {
      return ['open', 'in_review', 'action_taken'].includes(c.status);
    }
    if (statusFilter === 'overdue') {
      return c.is_overdue || c.status.startsWith('escalated_');
    }
    if (statusFilter === 'resolved') {
      return c.status === 'resolved';
    }
    return true;
  });

  return (
    <div
      className={`mx-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8 ${isManager ? 'max-w-6xl' : 'max-w-5xl'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Complaints &amp; Support
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Report food quality or hygiene issues, request sick-care, or contact wardens.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            aria-label="Refresh complaints"
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          {!isManager && section === 'complaints' && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {showForm ? 'Hide Form' : 'File Complaint'}
            </button>
          )}
        </div>
      </div>

      <div className="mt-5 mb-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <GlassSegmented
          ariaLabel="Complaints and welfare sections"
          value={section}
          onChange={changeSection}
          nowrap
          options={[
            { value: 'complaints', label: 'Complaints', mobileLabel: 'Issues', icon: ShieldAlert },
            { value: 'care', label: 'Missed Meal & Care', mobileLabel: 'Care', icon: HeartPulse },
            { value: 'rules', label: 'Charter & Stats', mobileLabel: 'Charter', icon: Scale },
          ]}
        />
      </div>

      <div key={section} className="animate-fade-in-up">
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
            {!isManager && showForm && (
                <form
                  onSubmit={handleSubmit}
                  className="animate-fade-in-up mt-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs sm:p-6"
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
                    className="mt-1 min-h-[44px] w-full rounded-2xl border border-stone-200/80 bg-white/80 px-3.5 text-sm backdrop-blur-md transition-colors duration-150 hover:border-stone-300"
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
                    className="mt-1 w-full rounded-2xl border border-stone-200/80 bg-white/80 px-3.5 py-2.5 text-sm backdrop-blur-md transition-colors duration-150 hover:border-stone-300"
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className={`min-h-[42px] px-6 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                  >
                    {submitting ? 'Submitting...' : 'Submit Complaint'}
                  </button>
                </div>
              </form>
            )}

            {/* Smooth CSS grid-row Escalation Accordion */}
            {contacts && (
              <div className="mt-5 overflow-hidden rounded-2xl border border-stone-200/80 bg-white/85 backdrop-blur-md">
                <button
                  type="button"
                  aria-expanded={showEscalation}
                  onClick={() => setShowEscalation((v) => !v)}
                  className="pw-press flex min-h-[48px] w-full items-center justify-between gap-2 px-5 py-3 text-left text-sm font-semibold text-stone-800 hover:bg-stone-50"
                >
                  <span className="flex items-center gap-2">
                    <ShieldAlert
                      className="h-4 w-4 text-rose-700"
                      aria-hidden="true"
                    />
                    <span>Unresolved after {contacts.escalation_hours}h?</span>
                    <span className="rounded-full border border-rose-500/25 bg-rose-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                      Escalate
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-stone-500 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      showEscalation ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                <Collapsible open={showEscalation}>
                  <div className="border-t border-stone-100 p-4">
                    <EscalationContactsPanel
                      contacts={contacts}
                      isManager={isManager}
                      onSave={handleSaveContacts}
                      compact
                    />
                  </div>
                </Collapsible>
              </div>
            )}

            {complaints.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
                <GlassChips
                  ariaLabel="Filter complaints by status"
                  value={statusFilter}
                  onChange={setStatusFilter}
                  size="sm"
                  options={STATUS_FILTER_CHIPS}
                />
                <span className="text-xs font-medium tabular-nums text-stone-500">
                  {filteredComplaints.length} of {complaints.length}
                </span>
              </div>
            )}

            {loading ? (
              <ListCardsSkeleton count={2} />
            ) : filteredComplaints.length === 0 ? (
              <div className="mt-5 rounded-2xl border border-stone-200 bg-white p-10 text-center">
                <ShieldAlert className="mx-auto h-10 w-10 text-stone-400" aria-hidden="true" />
                <p className="mt-2 text-sm text-stone-600">
                  {complaints.length === 0
                    ? 'No complaints yet.'
                    : 'No complaints match this filter.'}
                </p>
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                {filteredComplaints.map((complaint) => (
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
                        payload.status === 'action_taken'
                          ? 'Action Taken update sent for student confirmation.'
                          : 'Marked In Progress and student notified.',
                      )
                    }
                    onResolve={(id, payload) =>
                      runAction(
                        id,
                        () => api.resolveComplaintByStudent(token, id, payload),
                        payload.action === 'confirm_resolve'
                          ? 'Thank you — issue marked Resolved.'
                          : 'Follow-up sent to the Mess Manager.',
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
    </div>
  );
}
