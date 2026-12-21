import { useState } from 'react';
import {
  AlertOctagon,
  HeartPulse,
  Mail,
  MapPin,
  Phone,
  Pill,
  Save,
  Settings,
  Stethoscope,
} from 'lucide-react';
import { Collapsible } from './Collapsible';
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
  SEMANTIC_RED_SUBMIT_CLS,
} from './GlassControls';

export function EmergencyDoctorGuide({
  guide,
  contacts,
  isManager,
  onSaveContacts,
  onQuickPoisoningReport,
}) {
  const [editing, setEditing] = useState(false);
  const [docName, setDocName] = useState(contacts?.campus_doctor_name || 'Campus Emergency Doctor');
  const [docPhone, setDocPhone] = useState(contacts?.campus_doctor_phone || '');
  const [docEmail, setDocEmail] = useState(contacts?.campus_doctor_email || '');
  const [infirmary, setInfirmary] = useState(contacts?.infirmary_location || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const handleSave = async (event) => {
    event.preventDefault();
    setErr('');
    setSaving(true);
    try {
      await onSaveContacts({
        campus_doctor_name: docName.trim() || 'Campus Emergency Doctor',
        campus_doctor_phone: docPhone.trim() || null,
        campus_doctor_email: docEmail.trim() || null,
        infirmary_location: infirmary.trim() || null,
      });
      setEditing(false);
    } catch (error) {
      setErr(error.message || 'Could not update doctor contacts.');
    } finally {
      setSaving(false);
    }
  };

  if (!guide) return null;

  return (
    <div className="space-y-5">
      <section
        aria-label="Emergency Doctor and Helplines"
        className="grid grid-cols-1 gap-4 md:grid-cols-2"
      >
        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                Campus Medical Desk
              </p>
              <h2 className="mt-0.5 text-base font-semibold text-stone-900">
                {contacts?.campus_doctor_name || 'Campus Emergency Doctor'}
              </h2>
              {contacts?.infirmary_location ? (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-stone-600">
                  <MapPin className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                  {contacts.infirmary_location}
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-stone-500">Location — not set</p>
              )}
            </div>
            {isManager && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 px-3 text-xs font-semibold ${GLASS_NEUTRAL_BTN_CLS}`}
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                {editing ? 'Close' : 'Edit'}
              </button>
            )}
          </div>

          <Collapsible open={!editing}>
            <div className="mt-4 space-y-2.5">
              <div className="flex flex-wrap gap-2">
                {contacts?.campus_doctor_phone ? (
                  <a
                    href={`tel:${contacts.campus_doctor_phone}`}
                    className={`inline-flex min-h-[40px] items-center gap-2 px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                  >
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    {contacts.campus_doctor_phone}
                  </a>
                ) : (
                  <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-3 text-xs text-stone-600">
                    <Phone className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                    Phone — not set
                  </span>
                )}
                {contacts?.campus_doctor_email ? (
                  <a
                    href={`mailto:${contacts.campus_doctor_email}?subject=${encodeURIComponent(
                      '[PlateWise Urgent Medical / Food Illness]',
                    )}`}
                    className={`inline-flex min-h-[40px] items-center gap-2 px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
                  >
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    {contacts.campus_doctor_email}
                  </a>
                ) : (
                  <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-3 text-xs text-stone-600">
                    <Mail className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                    Email — not set
                  </span>
                )}
              </div>

              {!isManager && onQuickPoisoningReport && (
                <button
                  type="button"
                  onClick={onQuickPoisoningReport}
                  className={`inline-flex min-h-[40px] w-full items-center justify-center gap-2 px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
                >
                  <HeartPulse className="h-4 w-4" aria-hidden="true" />
                  Report Suspected Food Poisoning (Urgent Referral)
                </button>
              )}
            </div>
          </Collapsible>

          <Collapsible open={editing}>
            <form onSubmit={handleSave} className="mt-4 space-y-2.5">
              <input
                aria-label="Campus Doctor name"
                type="text"
                required
                value={docName}
                onChange={(e) => setDocName(e.target.value)}
                placeholder="Dr. Name / Campus Health Center"
                className="min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  aria-label="Campus Doctor phone"
                  type="tel"
                  value={docPhone}
                  onChange={(e) => setDocPhone(e.target.value)}
                  placeholder="+91 XXXXX XXXXX"
                  className="min-h-[44px] rounded-xl border border-stone-200 px-3 text-sm tabular-nums transition-colors duration-150 hover:border-stone-300"
                />
                <input
                  aria-label="Campus Doctor email"
                  type="email"
                  value={docEmail}
                  onChange={(e) => setDocEmail(e.target.value)}
                  placeholder="doctor@college.edu"
                  className="min-h-[44px] rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
                />
              </div>
              <input
                aria-label="Infirmary location"
                type="text"
                value={infirmary}
                onChange={(e) => setInfirmary(e.target.value)}
                placeholder="e.g. Ground Floor, Academic Block B (24×7 Nurse)"
                className="min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
              />
              {err && (
                <p role="alert" className="animate-fade-in-up text-xs font-medium text-rose-700">
                  {err}
                </p>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className={`inline-flex min-h-[42px] items-center gap-1.5 px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {saving ? 'Saving...' : 'Save Doctor Contact'}
                </button>
              </div>
            </form>
          </Collapsible>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5 shadow-xs">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-rose-700">
            <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
            24×7 Emergency Helplines (Odisha / India)
          </p>
          <ul className="mt-3 space-y-2.5">
            {guide.helplines.map((line) => (
              <li
                key={line.number}
                className="flex items-center justify-between gap-3 rounded-xl border border-rose-200/80 bg-white px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-stone-900">{line.label}</p>
                  <p className="text-[11px] text-stone-600">{line.description}</p>
                </div>
                <a
                  href={`tel:${line.number}`}
                  className={`inline-flex min-h-[38px] shrink-0 items-center gap-1 px-3.5 text-sm font-bold tabular-nums ${SEMANTIC_RED_SUBMIT_CLS}`}
                >
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  {line.number}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="rounded-2xl border border-rose-300 bg-rose-50 p-5 shadow-xs">
        <h2 className="flex items-center gap-2 text-base font-semibold text-rose-900">
          <AlertOctagon className="h-5 w-5 shrink-0 text-rose-700" aria-hidden="true" />
          Food Poisoning Red Flags — Call 108 / Emergency Doctor Immediately
        </h2>
        <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-rose-900">
          {guide.red_flags.map((flag) => (
            <li key={flag}>{flag}</li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
              <Pill className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              {guide.title}
            </h2>
            <p className="mt-0.5 text-xs text-stone-600">
              General supportive care &amp; first-aid reference only — not a prescription or
              medical diagnosis.
            </p>
          </div>
        </div>

        <p className="mt-3 rounded-2xl border border-amber-500/25 bg-amber-500/[0.09] px-3 py-2 text-xs font-medium text-amber-800 backdrop-blur-sm">
          {guide.disclaimer}
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {guide.items.map((item) => (
            <article
              key={item.id}
              className="rounded-xl border border-stone-200 bg-stone-50/60 p-4"
            >
              <h3 className="text-sm font-semibold text-stone-900">{item.issue}</h3>
              <p className="mt-2 text-xs text-stone-700">
                <span className="font-semibold text-emerald-800">
                  Support / First Aid:
                </span>{' '}
                {item.basic_support}
              </p>
              <p className="mt-1.5 text-xs text-stone-700">
                <span className="font-semibold text-stone-900">Food &amp; Hydration:</span>{' '}
                {item.food_advice}
              </p>
              <p className="mt-2 rounded-lg border border-rose-200/80 bg-rose-50/70 px-2.5 py-1.5 text-[11px] font-medium text-rose-800">
                {item.caution}
              </p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
