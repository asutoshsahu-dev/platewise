export function formatRupeesFromPaise(paise, { showSign = false } = {}) {
  const num = Number(paise || 0);
  const abs = Math.abs(num);
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  if (num < 0) return `-₹${rupees}.${rem}`;
  if (showSign && num > 0) return `+₹${rupees}.${rem}`;
  return `₹${rupees}.${rem}`;
}

export function formatRupeesWhole(paise) {
  const num = Math.abs(Number(paise || 0));
  if (num % 100 === 0) return `₹${num / 100}`;
  return formatRupeesFromPaise(paise);
}

export function formatMealType(mealType) {
  const map = {
    breakfast: 'Breakfast',
    lunch: 'Lunch',
    snacks: 'Snacks',
    dinner: 'Dinner',
  };
  return map[mealType] || mealType;
}

export function formatTimeWindow(startsAt, endsAt) {
  const opts = { hour: 'numeric', minute: '2-digit' };
  const start = new Date(startsAt).toLocaleTimeString([], opts);
  const end = new Date(endsAt).toLocaleTimeString([], opts);
  return `${start} – ${end}`;
}

export function formatShortDate(dateStr) {
  const dt = new Date(`${dateStr}T00:00:00`);
  return dt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatTimestamp(isoString) {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  const datePart = dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const timePart = dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${datePart} · ${timePart}`;
}

export function formatCountdown(targetIso, nowMs) {
  const diffSec = Math.floor((new Date(targetIso).getTime() - nowMs) / 1000);
  if (diffSec <= 0) return { label: 'Cutoff passed', isLocked: true };
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const hh = String(hours).padStart(2, '0');
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (days > 0) {
    return { label: `Locks in ${days}d ${hh}h ${mm}m`, isLocked: false };
  }
  return { label: `Locks in ${hh}h ${mm}m ${ss}s`, isLocked: false };
}

export const TX_LABELS = {
  opt_out_credit: { label: 'Opt-Out Credit', tone: 'emerald' },
  opt_in_reversal: { label: 'Reversal', tone: 'rose' },
  guest_pass_debit: { label: 'Guest Pass', tone: 'rose' },
  guest_pass_refund: { label: 'Refund', tone: 'emerald' },
  walkin_penalty: { label: 'Walk-In Penalty', tone: 'rose' },
};

export function rupeesStringToPaise(input) {
  const cleaned = String(input ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}
