import { useState } from 'react';
import { ExternalLink, Mail, Phone, Save, Settings, ShieldAlert } from 'lucide-react';
import { Collapsible } from './Collapsible';
import {
  GLASS_NEUTRAL_BTN_CLS,
  SEMANTIC_GREEN_BTN_CLS,
  SEMANTIC_GREEN_SUBMIT_CLS,
  SEMANTIC_RED_BTN_CLS,
} from './GlassControls';

export function EscalationContactsPanel({ contacts, isManager, onSave, compact = false }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(contacts.chief_warden_name || 'College Chief Warden');
  const [phone, setPhone] = useState(contacts.chief_warden_phone || '');
  const [email, setEmail] = useState(contacts.chief_warden_email || '');
  const [hours, setHours] = useState(String(contacts.escalation_hours || 24));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const handleSave = async (event) => {
    event.preventDefault();
    setErr('');
    setSaving(true);
    try {
      await onSave({
        chief_warden_name: name.trim() || 'College Chief Warden',
        chief_warden_phone: phone.trim() || null,
        chief_warden_email: email.trim() || null,
        escalation_hours: Number(hours) || 24,
      });
      setEditing(false);
    } catch (error) {
      setErr(error.message || 'Could not update contacts.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Direct Escalation Contacts"
      className={`${compact ? '' : 'mt-6 '}grid grid-cols-1 gap-4 md:grid-cols-2`}
    >
      <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-rose-700">
              Level 1 Escalation · College
            </p>
            <h2 className="mt-0.5 text-base font-semibold text-stone-900">
              {contacts.chief_warden_name}
            </h2>
            <p className="mt-0.5 text-xs text-stone-600">
              Direct contact if a complaint isn&apos;t resolved within{' '}
              <span className="font-semibold tabular-nums">{contacts.escalation_hours}h</span>.
            </p>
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
          <div className="mt-4 flex flex-wrap gap-2">
            {contacts.chief_warden_phone ? (
              <a
                href={`tel:${contacts.chief_warden_phone}`}
                className={`inline-flex min-h-[40px] items-center gap-2 px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
              >
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                {contacts.chief_warden_phone}
              </a>
            ) : (
              <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-3 text-xs text-stone-600">
                <Phone className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                Phone — not set
              </span>
            )}
            {contacts.chief_warden_email ? (
              <a
                href={`mailto:${contacts.chief_warden_email}?subject=${encodeURIComponent(
                  '[PlateWise Hostel Mess Escalation]',
                )}`}
                className={`inline-flex min-h-[40px] items-center gap-2 px-4 text-xs font-semibold ${SEMANTIC_GREEN_BTN_CLS}`}
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                {contacts.chief_warden_email}
              </a>
            ) : (
              <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-stone-200/70 bg-stone-900/[0.04] px-3 text-xs text-stone-600">
                <Mail className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
                Email — not set
              </span>
            )}
          </div>
        </Collapsible>

        <Collapsible open={editing}>
          <form onSubmit={handleSave} className="mt-4 space-y-2.5">
            <input
              aria-label="Chief Warden name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Chief Warden Name"
              className="min-h-[44px] w-full rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                aria-label="Chief Warden phone number"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 XXXXX XXXXX"
                className="min-h-[44px] rounded-xl border border-stone-200 px-3 text-sm tabular-nums transition-colors duration-150 hover:border-stone-300"
              />
              <input
                aria-label="Chief Warden email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="chief.warden@college.edu"
                className="min-h-[44px] rounded-xl border border-stone-200 px-3 text-sm transition-colors duration-150 hover:border-stone-300"
              />
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="esc-hours" className="text-xs text-stone-600">
                Escalate after (hours):
              </label>
              <input
                id="esc-hours"
                type="number"
                min={1}
                max={720}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className="min-h-[40px] w-20 rounded-xl border border-stone-200 px-2 text-sm tabular-nums transition-colors duration-150 hover:border-stone-300"
              />
              <button
                type="submit"
                disabled={saving}
                className={`ml-auto inline-flex min-h-[40px] items-center gap-1.5 px-5 text-sm font-semibold ${SEMANTIC_GREEN_SUBMIT_CLS}`}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
            {err && (
              <p role="alert" className="animate-fade-in-up text-xs font-medium text-rose-700">
                {err}
              </p>
            )}
          </form>
        </Collapsible>
      </div>

      <div className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.08] p-5 shadow-xs backdrop-blur-sm">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-rose-700">
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          Level 2 Escalation · Government Portal
        </p>
        <h2 className="mt-0.5 text-base font-semibold text-stone-900">{contacts.portal_name}</h2>
        <p className="mt-1 text-xs leading-relaxed text-stone-600">
          If the issue is still not addressed by the mess manager or Chief Warden, file an official
          grievance directly on the Odisha FS&amp;CW portal.
        </p>
        <a
          href={contacts.portal_url}
          target="_blank"
          rel="noopener noreferrer"
          className={`mt-4 inline-flex min-h-[40px] items-center gap-2 px-4 text-xs font-semibold ${SEMANTIC_RED_BTN_CLS}`}
        >
          Open Odisha Food Portal
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
