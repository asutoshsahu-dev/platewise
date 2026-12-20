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

const MEAL_ORDER = { breakfast: 0, lunch: 1, snacks: 2, dinner: 3 };

function localDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDayHeading(dateStr) {
  const dt = new Date(`${dateStr}T00:00:00`);
  const short = dt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const now = new Date();
  const todayKey = localDateKey(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = localDateKey(tomorrow);
  if (dateStr === todayKey) return `Today · ${short}`;
  if (dateStr === tomorrowKey) return `Tomorrow · ${short}`;
  return short;
}

export function groupMealsByDate(meals) {
  const buckets = new Map();
  for (const meal of meals) {
    const key = meal.meal_date;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(meal);
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateStr, items]) => ({
      date: dateStr,
      heading: formatDayHeading(dateStr),
      meals: [...items].sort((a, b) => (MEAL_ORDER[a.meal_type] ?? 9) - (MEAL_ORDER[b.meal_type] ?? 9)),
    }));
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
  special_request_debit: { label: 'Special Meal', tone: 'rose' },
  special_request_refund: { label: 'Meal Refund', tone: 'emerald' },
  missed_meal_compensation: { label: 'Shortage Compensation', tone: 'emerald' },
  wallet_topup: { label: 'Wallet Top-Up', tone: 'emerald' },
};

export const TOPUP_METHOD_LABELS = {
  upi: 'UPI',
  cash: 'Cash at Mess Office',
  bank_transfer: 'Bank Transfer',
  demo_sandbox: 'Demo Sandbox',
};

export const TOPUP_STATUS_META = {
  pending: { label: 'Pending Verification', tone: 'amber' },
  approved: { label: 'Approved & Credited', tone: 'emerald' },
  rejected: { label: 'Declined', tone: 'rose' },
  cancelled: { label: 'Cancelled', tone: 'stone' },
};

export const DIET_PREFERENCE_OPTIONS = [
  { value: '', label: 'Not specified (Optional)' },
  { value: 'veg', label: 'Veg' },
  { value: 'non_veg', label: 'Non-Veg' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'jain', label: 'Jain (No onion / garlic)' },
];

export const DIET_PREFERENCE_LABELS = Object.fromEntries(
  DIET_PREFERENCE_OPTIONS.filter((item) => item.value).map((item) => [item.value, item.label]),
);

export const SKIP_REASON_OPTIONS = [
  { value: 'going_home', label: 'Going home' },
  { value: 'eating_out', label: 'Eating out' },
  { value: 'unwell_sick', label: 'Unwell / Sick' },
  { value: 'fasting', label: 'Fasting' },
  { value: 'exam_study', label: 'Exam / Study' },
  { value: 'late_class_lab', label: 'Late class / Lab' },
  { value: 'menu_preference', label: 'Menu preference' },
  { value: 'other', label: 'Other' },
];

export const SKIP_REASON_LABELS = Object.fromEntries(
  SKIP_REASON_OPTIONS.map((item) => [item.value, item.label]),
);

export const CARE_REQUEST_KIND_LABELS = {
  food_shortage: 'Food Shortage (Compliant Student)',
  late_arrival_valid: 'Late Return (Valid Reason)',
  sick_care_meal: 'Sick-Care Light Meal / ORS',
  first_aid_referral: 'First-Aid / Infirmary Referral',
};

export const CARE_REQUEST_STATUS_META = {
  pending: { label: 'Pending Review', tone: 'amber' },
  approved_fulfilled: { label: 'Support Arranged', tone: 'emerald' },
  compensated: { label: 'Compensated', tone: 'emerald' },
  declined: { label: 'Declined', tone: 'rose' },
};

export const REQUEST_STATUS_META = {
  pending_approval: { label: 'Pending Approval', tone: 'amber' },
  awaiting_payment: { label: 'Accepted · Pay Now', tone: 'emerald' },
  paid: { label: 'Paid · Queued', tone: 'emerald' },
  preparing: { label: 'Preparing', tone: 'amber' },
  prepared: { label: 'Prepared', tone: 'emerald' },
  rejected: { label: 'Declined', tone: 'rose' },
  refunded: { label: 'Not Prepared · Refunded', tone: 'rose' },
  cancelled: { label: 'Cancelled', tone: 'stone' },
};

export const COMPLAINT_CATEGORY_LABELS = {
  hygiene: 'Hygiene',
  food_quality: 'Food Quality',
  quantity: 'Quantity',
  billing_refund: 'Billing / Refund',
  staff_behavior: 'Staff Behavior',
  other: 'Other',
};

export const COMPLAINT_STATUS_META = {
  open: { label: 'Open', tone: 'amber' },
  in_review: { label: 'In Review', tone: 'amber' },
  resolved: { label: 'Resolved', tone: 'emerald' },
  escalated_warden: { label: 'Escalated · Chief Warden', tone: 'rose' },
  escalated_fscw: { label: 'Escalated · FS&CW Odisha', tone: 'rose' },
};

export function buildComplaintMailto(contacts, complaint) {
  if (!contacts?.chief_warden_email) return null;
  const subject = `[PlateWise Complaint #${complaint.id}] ${complaint.title}`;
  const body = [
    `Respected ${contacts.chief_warden_name},`,
    '',
    `I would like to escalate an unresolved hostel mess complaint:`,
    `Complaint ID: #${complaint.id}`,
    `Category: ${COMPLAINT_CATEGORY_LABELS[complaint.category] || complaint.category}`,
    `Severity: ${complaint.severity}`,
    `Title: ${complaint.title}`,
    `Details: ${complaint.description}`,
    '',
    `Please look into this issue at the earliest.`,
    `Submitted by: ${complaint.student_name}`,
  ].join('\n');
  return `mailto:${encodeURIComponent(contacts.chief_warden_email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function rupeesStringToPaise(input) {
  const cleaned = String(input ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}
