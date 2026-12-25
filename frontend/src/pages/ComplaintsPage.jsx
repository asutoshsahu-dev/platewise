import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, HeartPulse, ImagePlus, Plus, RefreshCw, Scale, ShieldAlert, X } from 'lucide-react';
import { api, isAbortError } from '../api';
import { readCacheData, userCacheKey, writeCache } from '../cache';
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
  const [showEscalation, setShowEscalation] = useState(false);
  const contactsKey = userCacheKey(token, 'complaint-contacts');
  const complaintsKey = userCacheKey(token, 'complaints');
  const initialComplaints = readCacheData(complaintsKey);
  const [contacts, setContacts] = useState(() => readCacheData(contactsKey) ?? null);
  const [charter, setCharter] = useState(null);
  const [medicalGuide, setMedicalGuide] = useState(null);
  const [complaints, setComplaints] = useState(() => initialComplaints ?? []);
  const [loading, setLoading] = useState(() => initialComplaints === undefined);
  const [busyId, setBusyId] = useState(null);
  const [form, setForm] = useState({
    category: 'food_quality',
    severity: 'normal',
    title: '',
    description: '',
    photos: [],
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

  const loadData = useCallback(async (signal) => {
    try {
      // Load complaints + contacts without blocking on static charter/guide docs.
      const staticPromise = Promise.all([
        api.getCharter().catch(() => null),
        api.getMedicalGuide().catch(() => null),
      ]);
      const [contactData, list] = await Promise.all([
        api.getComplaintContacts(token, { signal }),
        api.getComplaints(token, { signal }),
      ]);
      if (signal?.aborted) return;
      writeCache(contactsKey, contactData);
      writeCache(complaintsKey, list);
      setContacts(contactData);
      setComplaints(list);
      if (!isManager && list.length === 0) {
        setShowForm(true);
      }
      setLoading(false);
      staticPromise.then(([charterData, guideData]) => {
        if (signal?.aborted) return;
        if (charterData) setCharter(charterData);
        if (guideData) setMedicalGuide(guideData);
      });
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      showToast({ tone: 'rose', text: err.message || 'Failed to load complaints.' });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [token, isManager, showToast, contactsKey, complaintsKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const photoNote =
        form.photos.length > 0
          ? `\n[Attached ${form.photos.length} photo${form.photos.length === 1 ? '' : 's'}: ${form.photos.map((p) => p.name).join(', ')}]`
          : '';
      await api.createComplaint(token, {
        category: form.category,
        severity: form.severity,
        title: form.title.trim(),
        description: `${form.description.trim()}${photoNote}`,
      });
      setForm({ category: 'food_quality', severity: 'normal', title: '', description: '', photos: [] });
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
    writeCache(contactsKey, updated);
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

  const statusCounts = {
    all: complaints.length,
    open: complaints.filter((c) => ['open', 'in_review', 'action_taken'].includes(c.status)).length,
    overdue: complaints.filter((c) => c.is_overdue || c.status.startsWith('escalated_')).length,
    resolved: complaints.filter((c) => c.status === 'resolved').length,
  };

  const severityWeight = { urgent: 0, high: 1, normal: 2 };
  const filteredComplaints = complaints
    .filter((c) => {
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
    })
    .sort((a, b) => {
      const aEsc = a.is_overdue || a.status.startsWith('escalated_') ? 0 : a.status === 'resolved' ? 2 : 1;
      const bEsc = b.is_overdue || b.status.startsWith('escalated_') ? 0 : b.status === 'resolved' ? 2 : 1;
      if (aEsc !== bEsc) return aEsc - bEsc;
      return (severityWeight[a.severity] ?? 2) - (severityWeight[b.severity] ?? 2);
    });

  return (
    <div
      className={`mx-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8 ${isManager ? 'max-w-6xl' : 'max-w-5xl'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="pw-heading text-2xl font-bold tracking-tight text-stone-900">
            Complaints &amp; Care
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            {isManager
              ? 'Review student complaints, post action updates, and handle care requests.'
              : 'Report food quality or hygiene issues, request sick-care, or contact wardens.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadData()}
            aria-label="Refresh complaints"
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center ${GLASS_NEUTRAL_BTN_CLS}`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
          {!isManager && section === 'complaints' && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 px-4 text-sm font-semibold ${
                showForm ? GLASS_NEUTRAL_BTN_CLS : SEMANTIC_GREEN_SUBMIT_CLS
              }`}
            >
              {showForm ? (
                <>
                  <X className="h-4 w-4" aria-hidden="true" />
                  Hide Form
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  File Complaint
                </>
              )}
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
                    <p className="mt-1 text-[11px] text-stone-500">
                      {form.severity === 'urgent'
                        ? 'Safety, hygiene hazard, or illness risk.'
                        : form.severity === 'high'
                          ? 'Repeated issue affecting multiple students.'
                          : 'General quality, quantity, or billing concern.'}
                    </p>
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
                <div className="mt-3">
                  <p className="text-xs font-medium text-stone-600">
                    Optional Photos (demo preview — filenames only; cloud upload not connected)
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <label className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}>
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Attach Photo
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          const picked = Array.from(e.target.files || []).slice(0, 2 - form.photos.length);
                          const mapped = picked.map((f) => ({ name: f.name, url: URL.createObjectURL(f) }));
                          setForm((p) => ({ ...p, photos: [...p.photos, ...mapped].slice(0, 2) }));
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {form.photos.map((ph, idx) => (
                      <div key={ph.url} className="relative h-12 w-12 overflow-hidden rounded-lg border border-stone-200">
                        <img src={ph.url} alt={ph.name} className="h-full w-full object-cover" />
                        <button
                          type="button"
                          aria-label={`Remove ${ph.name}`}
                          onClick={() =>
                            setForm((p) => ({ ...p, photos: p.photos.filter((_, i) => i !== idx) }))
                          }
                          className="absolute right-0.5 top-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-[9px] text-white"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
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
                    <span>
                      First response target: 24h · Auto-escalates to Chief Warden after 7 days unresolved
                    </span>
                    <span className="hidden rounded-full border border-rose-500/25 bg-rose-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 sm:inline-flex">
                      Escalation Contacts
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
                  options={STATUS_FILTER_CHIPS.map((opt) => ({
                    ...opt,
                    label: `${opt.label} (${statusCounts[opt.value] ?? 0})`,
                  }))}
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
