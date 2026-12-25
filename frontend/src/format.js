export function formatRupeesFromPaise(paise, { showSign = false } = {}) {
  const num = Number(paise || 0);
  const abs = Math.abs(num);
  const rupees = Math.floor(abs / 100).toLocaleString('en-IN');
  const rem = String(abs % 100).padStart(2, '0');
  if (num < 0) return `-₹${rupees}.${rem}`;
  if (showSign && num > 0) return `+₹${rupees}.${rem}`;
  return `₹${rupees}.${rem}`;
}

export function formatRupeesWhole(paise) {
  const num = Number(paise || 0);
  const abs = Math.abs(num);
  if (abs % 100 === 0) {
    const sign = num < 0 ? '-' : '';
    return `${sign}₹${Math.round(abs / 100).toLocaleString('en-IN')}`;
  }
  return formatRupeesFromPaise(paise);
}

export function formatPlural(count, singular, plural = `${singular}s`) {
  const n = Number(count || 0);
  return `${n.toLocaleString('en-IN')} ${n === 1 ? singular : plural}`;
}

export function formatPlates(count) {
  return formatPlural(count, 'plate', 'plates');
}

export function formatHumanEnum(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  return str
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export const SURPLUS_TARGET_LABELS = {
  staff_guards: 'Staff & Guards',
  ngo_volunteers: 'NGO Volunteers',
  both: 'Staff & NGOs',
};

export function formatSurplusTarget(target) {
  return SURPLUS_TARGET_LABELS[target] || formatHumanEnum(target);
}

export const DAY_TAG_META = {
  normal: null,
  exam_week: { label: 'Exam Week', tone: 'amber' },
  festive_special: { label: 'Festive Special', tone: 'emerald' },
  campus_special: { label: 'Campus Special', tone: 'emerald' },
  holiday: { label: 'Holiday', tone: 'amber' },
};

export function formatDayTagLabel(dayTag) {
  return DAY_TAG_META[dayTag]?.label || (dayTag && dayTag !== 'normal' ? formatHumanEnum(dayTag) : '');
}

export const DIET_OPTION_LABELS = {
  veg: 'Veg',
  egg: 'Egg',
  non_veg: 'Non-Veg',
  veg_egg: 'Veg / Egg',
  veg_non_veg: 'Veg / Non-Veg',
  mixed: 'Mixed',
};

export function formatDietLabel(tag) {
  return DIET_OPTION_LABELS[tag] || formatHumanEnum(tag);
}

export const MEAL_SLOT_RATES_PAISE = {
  breakfast: 3000,
  lunch: 4500,
  snacks: 2000,
  dinner: 4500,
};

export function formatIstDateTimeTooltip(isoString) {
  if (!isoString) return '';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '';
  const datePart = dt.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timePart = dt.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart} IST`;
}

export function formatMealType(mealType) {
  const map = {
    breakfast: 'Breakfast',
    lunch: 'Lunch',
    snacks: 'Evening Snacks',
    dinner: 'Dinner',
  };
  return map[mealType] || mealType;
}

export function toTitleCase(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  return raw.replace(/\S+/g, (word) => {
    if (word.length <= 2 && /^[a-z]+$/i.test(word) && ['of', 'to', 'in', 'on', 'at', 'by', 'or'].includes(word.toLowerCase())) {
      return word.toLowerCase();
    }
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  });
}

export const IST_TIMEZONE = 'Asia/Kolkata';

export function getIstDateStr(offsetDays = 0, baseMs = Date.now()) {
  const shifted = new Date(baseMs + offsetDays * 86400000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(shifted);
  const get = (type) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDaysToDateStr(dateStr, offsetDays) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return getIstDateStr(offsetDays);
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  if (Number.isNaN(dt.getTime())) return getIstDateStr(offsetDays);
  return dt.toISOString().slice(0, 10);
}

export function isWeekendDateStr(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 || day === 6;
}

export function formatIstTime(isoString) {
  if (!isoString) return '—';
  return new Date(isoString).toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatIstTimeWindow(startsAt, endsAt) {
  return `${formatIstTime(startsAt)} – ${formatIstTime(endsAt)} IST`;
}

export function formatDurationHours(hours) {
  const n = Number(hours || 0);
  const txt = Number.isInteger(n) ? String(n) : n.toFixed(1);
  return `${txt} ${n === 1 ? 'hr' : 'hrs'}`;
}

export function formatPollCountdown(opensAtIso, closesAtIso, nowMs) {
  const openMs = new Date(opensAtIso).getTime();
  const closeMs = new Date(closesAtIso).getTime();
  if (nowMs < openMs) {
    const cd = formatCountdown(opensAtIso, nowMs);
    return { state: 'upcoming', label: cd.label.replace(/^Locks in /, 'Opens in ') };
  }
  if (nowMs < closeMs) {
    const cd = formatCountdown(closesAtIso, nowMs);
    return { state: 'open', label: cd.label.replace(/^Locks in /, 'Closes in ') };
  }
  return { state: 'closed', label: 'Closed' };
}

export function formatVotePct(pct) {
  const num = Number(pct || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(1).replace(/\.0$/, '');
}

export const FALLBACK_STANDARD_SCHEDULES = [
  {
    meal_type: 'breakfast',
    display_name: 'Breakfast',
    serving_summary: '7:30 AM – 9:30 AM (Weekends: 8:00 AM – 10:00 AM)',
    cutoff_summary: '10:00 PM (previous night)',
    poll_window_summary: '6:00 PM – 10:00 PM (1 day before)',
    poll_duration_hours: 4,
    weekday_start_time: '07:30',
    weekday_end_time: '09:30',
    weekend_start_time: '08:00',
    weekend_end_time: '10:00',
    cutoff_day_offset: -1,
    cutoff_time: '22:00',
    poll_open_day_offset: -1,
    poll_open_time: '18:00',
    poll_close_day_offset: -1,
    poll_close_time: '22:00',
    credit_value_paise: 3000,
    guest_price_paise: 4500,
  },
  {
    meal_type: 'lunch',
    display_name: 'Lunch',
    serving_summary: '12:30 PM – 2:30 PM',
    cutoff_summary: '9:00 AM (same day)',
    poll_window_summary: '6:00 PM – 10:00 PM (1 day before)',
    poll_duration_hours: 4,
    weekday_start_time: '12:30',
    weekday_end_time: '14:30',
    weekend_start_time: '12:30',
    weekend_end_time: '14:30',
    cutoff_day_offset: 0,
    cutoff_time: '09:00',
    poll_open_day_offset: -1,
    poll_open_time: '18:00',
    poll_close_day_offset: -1,
    poll_close_time: '22:00',
    credit_value_paise: 4500,
    guest_price_paise: 6000,
  },
  {
    meal_type: 'snacks',
    display_name: 'Evening Snacks',
    serving_summary: '5:00 PM – 6:00 PM',
    cutoff_summary: '2:30 PM (same day)',
    poll_window_summary: '6:00 PM – 10:00 PM (1 day before)',
    poll_duration_hours: 4,
    weekday_start_time: '17:00',
    weekday_end_time: '18:00',
    weekend_start_time: '17:00',
    weekend_end_time: '18:00',
    cutoff_day_offset: 0,
    cutoff_time: '14:30',
    poll_open_day_offset: -1,
    poll_open_time: '18:00',
    poll_close_day_offset: -1,
    poll_close_time: '22:00',
    credit_value_paise: 2000,
    guest_price_paise: 3000,
  },
  {
    meal_type: 'dinner',
    display_name: 'Dinner',
    serving_summary: '8:00 PM – 10:00 PM',
    cutoff_summary: '4:30 PM (same day)',
    poll_window_summary: '6:00 PM – 10:00 PM (1 day before)',
    poll_duration_hours: 4,
    weekday_start_time: '20:00',
    weekday_end_time: '22:00',
    weekend_start_time: '20:00',
    weekend_end_time: '22:00',
    cutoff_day_offset: 0,
    cutoff_time: '16:30',
    poll_open_day_offset: -1,
    poll_open_time: '18:00',
    poll_close_day_offset: -1,
    poll_close_time: '22:00',
    credit_value_paise: 4500,
    guest_price_paise: 6000,
  },
];

export function getMealFormDefaults(dateStr, mealType, schedules = FALLBACK_STANDARD_SCHEDULES) {
  const spec =
    schedules.find((s) => s.meal_type === mealType) || FALLBACK_STANDARD_SCHEDULES[1];
  const weekend = isWeekendDateStr(dateStr);
  return {
    startsTime: weekend ? spec.weekend_start_time : spec.weekday_start_time,
    endsTime: weekend ? spec.weekend_end_time : spec.weekday_end_time,
    cutoffDate: addDaysToDateStr(dateStr, spec.cutoff_day_offset),
    cutoffTime: spec.cutoff_time,
    creditRupees: String(Math.round(spec.credit_value_paise / 100)),
    guestRupees: String(Math.round(spec.guest_price_paise / 100)),
    isWeekend: weekend,
  };
}

const MEAL_ORDER = { breakfast: 0, lunch: 1, snacks: 2, dinner: 3 };

export function formatIstLiveClock(ms) {
  const dt = new Date(ms);
  const datePart = dt.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const timePart = dt.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart} IST`;
}

export function formatDayHeading(dateStr, nowMs = Date.now()) {
  const dt = new Date(`${dateStr}T00:00:00+05:30`);
  const short = dt.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const todayKey = getIstDateStr(0, nowMs);
  const tomorrowKey = getIstDateStr(1, nowMs);
  if (dateStr === todayKey) return `Today · ${short}`;
  if (dateStr === tomorrowKey) return `Tomorrow · ${short}`;
  return short;
}

export function groupMealsByDate(meals, nowMs = Date.now()) {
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
      heading: formatDayHeading(dateStr, nowMs),
      meals: [...items].sort((a, b) => (MEAL_ORDER[a.meal_type] ?? 9) - (MEAL_ORDER[b.meal_type] ?? 9)),
    }));
}

export function formatTimeWindow(startsAt, endsAt) {
  const opts = { timeZone: IST_TIMEZONE, hour: 'numeric', minute: '2-digit', hour12: true };
  const start = new Date(startsAt).toLocaleTimeString('en-IN', opts);
  const end = new Date(endsAt).toLocaleTimeString('en-IN', opts);
  return `${start} – ${end}`;
}

export function formatShortDate(dateStr) {
  if (!dateStr) return '—';
  const dt = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(dt.getTime())) return String(dateStr);
  return dt.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatCompactDayLabel(dateStr, nowMs = Date.now()) {
  const todayKey = getIstDateStr(0, nowMs);
  const tomorrowKey = getIstDateStr(1, nowMs);
  if (dateStr === todayKey) return 'Today';
  if (dateStr === tomorrowKey) return 'Tomorrow';
  const dt = new Date(`${dateStr}T00:00:00+05:30`);
  return dt.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'short',
    day: 'numeric',
  });
}

export function formatTimestamp(isoString) {
  if (!isoString) return '—';
  const dt = new Date(isoString);
  const datePart = dt.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    month: 'short',
    day: 'numeric',
  });
  const timePart = dt.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart}`;
}

export function formatRelativeTimeAgo(isoString, nowMs = Date.now()) {
  if (!isoString) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(isoString).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatCountdown(targetIso, nowMs) {
  const diffSec = Math.floor((new Date(targetIso).getTime() - nowMs) / 1000);
  if (diffSec <= 0) return { label: 'Closed', isLocked: true };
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
};

export const TOPUP_STATUS_META = {
  pending: { label: 'Pending Verification', tone: 'amber' },
  approved: { label: 'Approved & Credited', tone: 'emerald' },
  rejected: { label: 'Declined', tone: 'rose' },
  cancelled: { label: 'Cancelled', tone: 'rose' },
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
  awaiting_payment: { label: 'Accepted · Pay Now', tone: 'amber' },
  paid: { label: 'Paid · Queued', tone: 'emerald' },
  preparing: { label: 'Preparing', tone: 'amber' },
  prepared: { label: 'Prepared', tone: 'emerald' },
  rejected: { label: 'Declined', tone: 'rose' },
  refunded: { label: 'Not Prepared · Refunded', tone: 'rose' },
  cancelled: { label: 'Cancelled', tone: 'rose' },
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
  in_review: { label: 'In Progress', tone: 'amber' },
  action_taken: { label: 'Waiting for Student to Resolve', tone: 'amber' },
  resolved: { label: 'Resolved', tone: 'emerald' },
  escalated_overdue: { label: 'Escalated – 7+ Days Overdue', tone: 'rose' },
  escalated_warden: { label: 'Escalated · Chief Warden', tone: 'rose' },
  escalated_fscw: { label: 'Escalated · FS&CW Odisha', tone: 'rose' },
};

export const CANTEEN_PASS_STATUS_META = {
  active: { label: 'Active', tone: 'emerald' },
  low_balance: { label: 'Low Balance', tone: 'amber' },
  frozen: { label: 'Frozen', tone: 'rose' },
  empty: { label: 'Empty', tone: 'rose' },
};

export const CANTEEN_TX_LABELS = {
  topup: { label: 'Top-Up', tone: 'emerald' },
  canteen_scan: { label: 'Canteen Scan', tone: 'rose' },
  shared_scan: { label: 'Shared Pass Scan', tone: 'amber' },
  refund: { label: 'Refund', tone: 'emerald' },
};

export const ROLE_LABELS = {
  student: 'Hostel Student',
  day_scholar: 'Day Scholar',
  manager: 'Manager / Admin',
  dean: 'Dean / Principal',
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
