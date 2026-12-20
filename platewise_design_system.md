# PlateWise — UI/UX Design System (`DESIGN.md`)

> **Aesthetic Direction:** *Fresh Emerald & Warm Stone* — a clean, light-first interface that pairs food-tech warmth with fintech-grade clarity. Designed for fast 1-tap mobile use by hostel students and high-contrast, glare-proof readability on mess-counter tablets.

---

## 1. Color Palette (Tailwind CSS)

### Brand & Neutral Surfaces
| Token | Role | Hex | Tailwind Class | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `brand-primary` | Deep Emerald | `#059669` | `emerald-600` | Primary CTAs (`Eating`, `Create Pass`), active nav, brand mark |
| `brand-hover` | Forest Green | `#047857` | `emerald-700` | Button hover states, active pills |
| `brand-tint` | Mint Wash | `#ECFDF5` | `emerald-50` | Subtle active card highlights, rebate badges |
| `accent-warm` | Warm Amber | `#D97706` | `amber-600` | Cutoff countdowns, `exam_week` / `holiday` calendar badges |
| `bg-canvas` | Warm Stone | `#FAFAF9` | `stone-50` | Global page background |
| `bg-surface` | Pure White | `#FFFFFF` | `white` | Meal cards, KPI tiles, ledger tables, modals |
| `border-subtle` | Soft Stone | `#E7E5E4` | `stone-200` | Card borders, dividers, input borders |
| `text-primary` | Deep Charcoal | `#1C1917` | `stone-900` | Headings, plate counts, rupee balances |
| `text-secondary` | Muted Slate | `#57534E` | `stone-600` | Menu items, timestamps, secondary labels |
| `text-muted` | Soft Gray | `#A8A29E` | `stone-400` | Disabled states, locked meal labels |

### Semantic Status Colors (Strict Usage)
Reserve these exclusively for **QR Counter Check-In**, **Ledger Transactions**, and **Cutoff Warnings**:

| State | Background | Text | Border | Hex |
| :--- | :--- | :--- | :--- | :--- |
| **Verified / Credit (`+₹`)** | `bg-emerald-50` | `text-emerald-700` | `border-emerald-200` | `#10B981` |
| **Blocked / Debit (`-₹`)** | `bg-rose-50` | `text-rose-700` | `border-rose-200` | `#E11D48` |
| **Duplicate / Warning** | `bg-amber-50` | `text-amber-800` | `border-amber-200` | `#F59E0B` |
| **Scanner Dark Frame** | `bg-stone-950` | `text-stone-50` | `border-stone-800` | `#0C0A09` |

---

## 2. Typography

* **Primary UI Font:** `Inter` (or `Plus Jakarta Sans` for headings + `Inter` for body)
* **Monospace / Numeric Font:** `JetBrains Mono` (optional for QR pass codes & transaction IDs)
* **Critical Rule:** Always apply Tailwind's **`tabular-nums`** class to:
  * Live meal cutoff countdowns (`01h 24m 10s`)
  * Wallet balances (`₹245.00`) & ledger deltas (`+₹45.00`)
  * Kitchen Prep Board plate counts (`142 Plates`)

### Type Scale
| Element | Tailwind Classes | Example |
| :--- | :--- | :--- |
| **Page Title** | `text-2xl font-bold tracking-tight text-stone-900` | `Today's Meals` |
| **Hero KPI (Prep Board)** | `text-4xl sm:text-5xl font-extrabold tabular-nums text-stone-900` | `142 Plates` |
| **Section Heading** | `text-lg font-semibold text-stone-900` | `Credit Ledger` |
| **Card Title** | `text-base font-semibold text-stone-900` | `Dinner · 7:30 PM – 9:30 PM` |
| **Body / Menu Items** | `text-sm text-stone-600 leading-relaxed` | `Paneer Butter Masala, Dal Tadka, 4 Roti, Rice` |
| **Micro Label / Badge** | `text-xs font-medium uppercase tracking-wider` | `LOCKS IN 01H 24M` |

---

## 3. Layout, Spacing & Elevation

* **Container Width:**
  * Student View: `max-w-3xl mx-auto px-4 py-6` (mobile-first, thumb-friendly)
  * Manager View: `max-w-6xl mx-auto px-4 sm:px-6 py-6` (dashboard grid)
* **Card Pattern:**
  * `bg-white border border-stone-200 rounded-2xl p-5 shadow-xs`
* **Border Radius:**
  * Cards & Modals: `rounded-2xl` (16px)
  * Buttons & Inputs: `rounded-xl` (12px)
  * Status Badges & Pills: `rounded-full`
* **Navigation:**
  * **Desktop:** Sticky top navbar (`h-16 bg-white/90 backdrop-blur border-b border-stone-200`).
  * **Mobile (Student):** Fixed bottom tab bar (`My Meals`, `My QR`, `Wallet`) so students can tap with one thumb while walking to the mess.

---

## 4. Core Component Specifications

### A. Login & 1-Click Demo Banner
* Split or centered card (`max-w-md`) on `bg-stone-50`.
* **Portfolio Highlight:** Place a distinct `"Instant Recruiter Demo"` box directly below the login form with two prominent 1-click buttons:
  * **`Try Demo Student`** (`bg-emerald-600 text-white hover:bg-emerald-700`)
  * **`Try Demo Manager`** (`bg-stone-900 text-white hover:bg-stone-800`)

### B. Student Meal Card (Opt-Out Toggle)
* **Header:** Meal type (`Lunch`) + serving window (`12:30 PM – 2:30 PM`) + `day_tag` badge (`exam_week` or `holiday` in amber pill if set).
* **Body:** Menu items list + rebate value tag (`Skip to earn ₹45`).
* **Footer:**
  * **Left:** Live countdown badge (`Locks in 01h 12m 05s` in `amber-600`, turns `stone-400` with lock icon once expired).
  * **Right:** Segmented 2-state toggle (`Eating` | `Skipping`):
    * `Eating`: `bg-emerald-600 text-white`
    * `Skipping`: `bg-rose-50 text-rose-700 border border-rose-200`
    * Locked (past `cutoff_at`): `opacity-60 cursor-not-allowed` with tooltip `"Cutoff passed"`.

### C. Immutable Credit Ledger (Wallet)
* **Top Summary Card:** Large balance (`₹180.00` in `tabular-nums`), monthly meals skipped count, and a primary `"Issue Guest Pass"` CTA.
* **Ledger Table:** Clean rows with:
  * Transaction type pill (`Opt-Out Credit`, `Guest Pass`, `Reversal`, `Walk-In Penalty`)
  * Timestamp (`Dec 20 · 10:14 AM`)
  * Right-aligned amount (`+₹45.00` in `text-emerald-600 font-semibold`, `-₹60.00` in `text-rose-600 font-semibold`).

### D. Counter QR Scanner (Manager View)
* **Camera Viewport:** Framed in a dark container (`bg-stone-950 rounded-2xl p-4`) to maximize contrast in bright mess halls.
* **Manual Fallback Input:** Directly below the camera for quick testing without a webcam.
* **Full-Width Verification Banner (Instant Feedback):**
  * **GREEN (`VERIFIED`):** Bold check icon + Student/Guest name + `"Plate Approved"`.
  * **RED (`OPTED_OUT_BLOCK`):** Bold stop icon + `"Opted out at 10:15 AM"` + secondary action button **`Allow Emergency Walk-In (-₹45)`**.
  * **YELLOW (`DUPLICATE_SCAN`):** Warning icon + `"Already checked in at 1:12 PM"`.

### E. Kitchen Prep Board & Analytics
* **Hero KPI Strip (4 Cards):**
  1. **Plates to Cook** (Highlighted with `border-emerald-500 bg-emerald-50/40` — `Confirmed Eating + Active Guest Passes`)
  2. **Confirmed Eating**
  3. **Confirmed Skipped**
  4. **Live Check-Ins** (with thin `emerald-600` progress bar: `94 / 142 served`)
* **Charts (`Chart.js` / `Recharts`):**
  * **Demand Forecast Bar/Line Chart:** Predicted turnout in `#059669` (`emerald-600`), full hostel capacity reference line in dashed `#A8A29E` (`stone-400`).
  * **Food Waste Trend Chart:** Leftover % line in `#D97706` (`amber-600`) with soft amber gradient fill.

---

## 5. CSS Custom Properties (Optional Drop-In)

```css
:root {
  --pw-bg: #fafaf9;
  --pw-surface: #ffffff;
  --pw-border: #e7e5e4;
  --pw-text: #1c1917;
  --pw-text-muted: #57534e;

  --pw-primary: #059669;
  --pw-primary-hover: #047857;
  --pw-accent: #d97706;

  --pw-success: #10b981;
  --pw-danger: #e11d48;
  --pw-warning: #f59e0b;
}
```

---

## 6. Accessibility & UX Checklist
* Maintain at least **4.5:1** contrast ratio for all body text (`stone-900` and `stone-600` on `white`/`stone-50`).
* Never rely on color alone for QR check-in results—always pair Green/Red/Yellow banners with distinct icons (`CheckCircle`, `XOctagon`, `AlertTriangle`) and clear text.
* Keep all student tap targets (opt-out toggles, bottom nav items, QR button) at least **44×44px** for effortless mobile use.