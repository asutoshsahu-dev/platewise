# PlateWise — Complete Feature Specification & Working Flow (For Dean Review)

**Prepared for:** Office of the Dean / Hostel Administration Review  
**Product:** PlateWise — Hostel Mess Opt-Out Ledger, Counter QR Anti-Ghosting System & Day Scholar Canteen Pass  
**Live Demo:** [https://platewisemess.vercel.app](https://platewisemess.vercel.app)  
**Document Version:** 1.1 (Updated after full product audit & P0–P2 enhancements — December 25, 2026)  
**Technology Stack:** React 19 + Vite 6 + Tailwind CSS v4 (`frontend/`) · FastAPI + SQLAlchemy 2 + Pydantic v2 (`backend/`) · Neon PostgreSQL (`psycopg` v3, Singapore `sin1`) · Deployed via Vercel Services  

---

## 1. Executive Summary

**PlateWise** replaces paper mess registers, guesswork cooking counts, manual fee disputes, and unrecorded grievances with a single, transparent, mobile-first platform connecting **Hostel Students**, **Day Scholars**, and the **Mess Manager / Kitchen Team**.

### Problems Solved
1. **Daily Food Waste & Guesswork Procurement:** Students mark *Eating* or *Skip* up to 4 days ahead before strict server-enforced IST cutoffs. The kitchen receives exact headcounts, dietary splits, guest passes, and a 4-week demand forecast before cooking begins.
2. **Ghost Opt-Outs & Duplicate Scans:** Every meal pass, guest pass, transferred plate, and Day Scholar canteen pass uses signed QR codes / short backup pass codes checked atomically at the counter. Skipping for credit and then eating is blocked, and duplicate screenshots are rejected.
3. **Opaque Credits & Manual Disputes:** Every rebate, reversal, guest pass debit/refund, special dish payment/refund, top-up, and canteen deduction is stored in **integer paise** (`4500` = `₹45.00`) inside **append-only ledgers** with ORM immutability guards (rows cannot be edited or silently deleted).
4. **Student Voice & Food Accountability:** Weekly *Student's Choice* flex dish polls let eating students shape the menu; a **7-day SLA grievance tracker** enforces student-owned resolution and escalates overdue issues automatically to the **College Chief Warden** and the **Odisha FS&CW Portal** (`https://food.odisha.gov.in`).
5. **Zero-Penalty Food Rescue:** Post-cutoff meal transfers (`Transfer My Meal`) and last-30-minute surplus donation alerts (`Donate Food` to NGO volunteers, workers/staff, and families in need) rescue unclaimed food instead of dumping it.

### Live Demo Credentials (Pre-Reset Clean State)
> The live database is clean with `₹500.00` starting balance on both student accounts, `0` noise records, and the full 7-day Odisha Regular Menu ready for walkthrough. Demo login cards appear on `/login` only when `VITE_SHOW_DEMO_LOGIN=true` (can be disabled in one click for real college rollout).

| Role | User ID | Email | Password | Starting State |
| :--- | :--- | :--- | :--- | :--- |
| **Hostel Student** | `HS-DEMO-01` | `hostel@platewise.demo` | `Hostel@123` | Block A · Room 204 · Diet: `Veg` · Wallet: `₹500.00` · `0` missed meals |
| **Day Scholar** | `DS-DEMO-01` | `dayscholar@platewise.demo` | `Scholar@123` | Canteen Balance: `₹500.00` · Active QR Pass · `0` shared passes |
| **Mess Manager** | `MGR-DEMO-01` | `manager@platewise.demo` | `Manager@123` | `Main Hostel Mess` · Gate: `Dining Hall Gate 1` |

*(Sign-in accepts **either** ID or Email, case-insensitive and trimmed.)*

---

## 2. System Architecture & Role Isolation

```mermaid
flowchart LR
    U["Desktop & Mobile Browsers (HTTPS)"] --> V["Vercel Services (platewisemess.vercel.app)"]
    V -->|"SPA Routes"| FE["React 19 + Vite + Tailwind CSS v4"]
    V -->|"/api/* & /health (sin1)"| BE["FastAPI REST API (10 Routers, 15 Services)"]
    BE --> DB[("Neon PostgreSQL (30 Tables, ACID Locks)")]
    BE --> PDF["Built-in Zero-Dependency PDF 1.4 Exporter"]
    FE -.->|"External Escalation Link"| FSCW["FS&CW Odisha Portal (food.odisha.gov.in)"]
    FE -.->|"Click-to-Share Text"| WA["WhatsApp / SMS / Phone Dialer"]
```

### Role-Based Access Control (Frontend Route Guards + Backend `401`/`403`)
Public self-registration is **disabled** (`POST /api/auth/register` returns `403 Forbidden`). All accounts are provisioned by the Mess Manager / Admin. Directly typing another role's URL (e.g., a Day Scholar visiting `/admin` or `/meals`) immediately redirects the user to their own dashboard with zero flash of protected content, and every API endpoint independently enforces JWT auth (`401`) and role authorization (`403`).

| Feature / Route | Hostel Student (`student`) | Day Scholar (`day_scholar`) | Mess Manager (`manager`) | Dean / Principal (`dean`) |
| :--- | :---: | :---: | :---: | :---: |
| `/meals` (`My Meals`) | Allowed | Blocked (`403`) | Redirected | Redirected |
| `/weekly-menu` (`Weekly Menu`) | Allowed | Blocked (`403`) | Available via API | Redirected |
| `/qr` (`My Meal QR` & Transfers) | Allowed | Blocked (`403`) | Redirected | Redirected |
| `/wallet` (`Wallet & Guest Passes`) | Allowed | Blocked (`403`) | Redirected | Redirected |
| `/polls` (`Dish Choice Polls`) | Vote (eating only) | Blocked (`403`) | Full CRUD + Close/Apply | Redirected |
| `/requests` (`Special Requests & Top-Ups`) | Submit & Pay own | Top-up submit only | Review, Approve, Fulfill | Redirected |
| `/complaints` (`Complaints & Care`) | File, Escalate, Resolve own | Blocked (`403`) | Respond, Update, Contacts (`Resolve` = `422`) | Redirected |
| `/pass`, `/share`, `/transactions` | Blocked (`403`) | Allowed | Redirected | Redirected |
| `/prep`, `/scanner`, `/analytics`, `/menu`, `/users`, `/inventory` | Blocked (`403`) | Blocked (`403`) | Allowed | Blocked (`403`) |
| `/executive` (`Executive View` — non-PII) | Blocked (`403`) | Blocked (`403`) | Allowed | Allowed (read-only) |
| Unknown routes | Safe 404 Page | Safe 404 Page | Safe 404 Page | Safe 404 Page |

---

## 3. Standard Meal Timings, Opt-Out Cutoffs & Pricing (`IST` / `Asia/Kolkata`)

All cutoff enforcement, serving windows, countdowns, and timestamps use authoritative server UTC time converted to **India Standard Time (`UTC+05:30`)** — never the user's browser clock. On PostgreSQL, `NOW()` is cached for 60s to avoid per-GET round-trips while keeping write-path cutoff checks strictly fresh.

| Meal Slot | Serving Window (IST) | Opt-Out Cutoff (IST) | Skip Credit | Guest Pass Price | Standard Poll Window (Nightly) |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **Breakfast** | 7:30 AM – 9:30 AM *(Weekends: 8:00 AM – 10:00 AM)* | 10:00 PM *(previous night)* | `₹30` | `₹45` | 6:00 PM – 10:00 PM *(1 day before)* |
| **Lunch** | 12:30 PM – 2:30 PM | 9:00 AM *(same day)* | `₹45` | `₹60` | 6:00 PM – 10:00 PM *(1 day before)* |
| **Evening Snacks** | 5:00 PM – 6:00 PM | 2:30 PM *(same day)* | `₹20` | `₹30` | 6:00 PM – 10:00 PM *(1 day before)* |
| **Dinner** | 8:00 PM – 10:00 PM | 4:30 PM *(same day)* | `₹45` | `₹60` | 6:00 PM – 10:00 PM *(1 day before)* |

> **Why Guest Pass Price ≠ Skip Credit:** Skip credits rebate the variable raw-ingredient cost saved by cooking one fewer plate, while guest pass prices cover full preparation, utility, and serving overhead.

---

## 4. Menu System — Regular Odisha Week, Exam Week & Festive / Campus Special

Every day carries **separate Veg options** at every slot (with `Egg` and `Non-Veg` clearly tagged). Managers can apply any preset for a single day or full week from `Menu Schedule` (`POST /api/manager/meals/apply-preset`). Mode badges (`EXAM WEEK`, `FESTIVE SPECIAL`, `CAMPUS SPECIAL`, `HOLIDAY`) appear **once on the Day Header**, never repeated on every meal card.

### 4.1 Regular Weekly Menu (Monday – Sunday, 28 Slots)

| Day | Breakfast | Lunch | Evening Snacks | Dinner |
| :--- | :--- | :--- | :--- | :--- |
| **Mon** | Chuda Upma with Roasted Peanuts + Paneer Bhurji / Boiled Eggs *(Veg / Egg)* | Steamed Rice, Dalma, Seasonal Bhaja, Curd & Salad *(Veg)* | Mudhi Mixture / Jhalmuri with Sprouts & Chana + Masala Chai *(Veg)* | Phulka, Palak Paneer / Tadka Dal & Salad *(Veg)* |
| **Tue** | Chakuli Pitha + Dalma / Ghuguni *(Veg)* | Rajma Masala, Jeera Rice, Cucumber Raita & Kachumber *(Veg)* | Sweet Corn & Roasted Peanut Chaat + Ginger Tea *(Veg)* | Whole-Wheat Paneer / Egg Bhurji Kathi Roll + Mint Dip *(Veg / Egg)* |
| **Wed** | Masala Oats with Sprouts & Peanuts + Banana *(Veg)* | Soya Chunks Pulao, Thick Yellow Dal, Raita & Salad *(Veg)* | **POLL SLOT** — Default: Grilled Paneer Sandwich *(Options: Grilled Paneer Sandwich / Light Bara & Ghuguni / Peri-Peri Makhana Bowl)* *(Veg)* | Moong Dal Khichdi, Curd & Roasted Papad *(Veg)* |
| **Thu** | Moong Dal Chilla + Mint Chutney & Curd *(Veg)* | Steamed Rice, Dal, Santula + Paneer Masala / Egg Curry *(Veg / Egg)* | Sattu Masala Cooler + Roasted Makhana *(Veg)* | Phulka, Soya Keema / Aloo Matar & Light Kheer *(Veg)* |
| **Fri** | Poha with Sprouts & Peanuts + Paneer Cubes / Boiled Eggs *(Veg / Egg)* | Dahi Pakhala, Aloo Bharta, Badi Chura & Roasted Veg *(Veg)* | Veg Cutlet / Bread Omelette + Tea / Cold Coffee *(Veg / Egg)* | Light Veg Pulao / Chicken Pulao + Cucumber Raita *(Veg / Non-Veg)* |
| **Sat** | Whole-Wheat Aloo / Paneer Paratha + Thick Curd & Pickle *(Veg)* | Chole Bowl, Jeera Rice, 2 Phulka, Boondi Raita & Salad *(Veg)* | Sprouts & Chana Bhel + Light Mint Cooler *(Veg)* | Phulka, Tadka Dal, Mix Veg Sabzi & Buttermilk *(Veg)* |
| **Sun** | Idli, Sambar, Coconut Chutney & Milk / Coffee *(Veg)* | Steamed Rice, Dal + Mushroom/Paneer Masala or Fish/Chicken Curry + Salad *(Veg / Non-Veg)* | Grilled Corn-Spinach Sandwich + Low-Sugar Cold Coffee *(Veg)* | **POLL SLOT** — Default: Veg Biryani + Raita *(Options: Veg Biryani + Raita / Paneer Butter Masala + Phulka / Light Chole Bhature · Optional Chicken Add-on)* *(Veg / Non-Veg)* |

### 4.2 Exam Week Preset (Light, Zero Food-Coma)
- **Breakfast:** Overnight Dahi Oats with Banana/Dates, Moong Dal Chilla or Boiled Eggs + Whole-Wheat Toast & Warm Milk *(Veg / Egg)*
- **Lunch:** Light Rice + Yellow Dal + Santula / Palak Paneer + Fresh Salad & Buttermilk *(Veg)*
- **Evening Snacks:** Roasted Chana/Peanuts/Makhana, Sattu Lemon Cooler or Banana + Peanut Butter *(Veg)*
- **Dinner:** Moong Dal Khichdi + Curd, Clear Veg/Chicken Soup + Soft Phulkas & Light Sabzi *(Veg / Non-Veg)*

### 4.3 Festive / Campus Special Preset (Religion-Neutral, Inclusive)
Designed for shared celebrations (Diwali, Eid, Christmas, Holi, Raja, Makar Sankranti, Nuakhai, Republic/Independence Day) with **strictly separated Veg and Non-Veg counters** and distinct Lunch vs. Dinner menus:
- **Breakfast:** Pitha Platter (Chakuli / Kakara) + Light Ghuguni + Filter Coffee / Milk *(Veg)*
- **Lunch:** Veg Pulao + Paneer Butter Masala + Dal Fry + Salad & Sweet Curd *(Separate Chicken/Egg Counter)*
- **Evening Snacks:** Baked Veg Puff + Roasted Dry-Fruit Chivda + Saffron Milk / Iced Tea *(Veg)*
- **Dinner (Poll Slot):** Hyderabadi Veg Biryani + Mirchi ka Salan + Chenna Poda / Kheer *(Optional Chicken/Egg Special Counter)* — poll options include Kashmiri Pulao + Paneer Lababdar and Jeera Pulao + Mushroom Masala.

**Privacy Note:** PlateWise intentionally does **not** collect religion or sensitive personal data. Only optional `diet_preference` (`veg`, `non_veg`, `eggetarian`, `jain`) is stored for kitchen headcounts.

---

## 5. Authentication, Account Security & Concurrency Safety

1. **Manager-Provisioned Accounts Only:** Public registration is disabled (`403`). Every account has a unique `student_id` and `email`.
2. **ID or Email Login (`POST /api/auth/login`):** Accepts either `identifier` or `email` (case-insensitive, trimmed), verifies password via **bcrypt** (max 72 UTF-8 bytes), checks `expected_role` tab match (`403` with one-click tab-switch hint if mismatched), and returns a typed HS256 JWT (`typ: "access"`, 24h expiry, bound to `token_version`).
3. **Forced Password Change on First Login:** Accounts created or password-reset by a Manager carry `must_change_password = true`, routing users straight to `SetNewPasswordPage` before unlocking any dashboard.
4. **Read-Only Student Identity Fields:** Non-managers can update only `phone`, `diet_preference`, and password (`PATCH /api/auth/me` ignores `name`, `hostel_block`, and `room_no` edits from students).
5. **Sign Out All Devices (`POST /api/auth/logout-all`):** Increments `token_version`, immediately invalidating all existing JWTs across devices.
6. **Frozen Accounts:** Managers can freeze any account (`canteen_frozen = true`) to block QR scanning immediately (`PASS_FROZEN`).
7. **Database Concurrency Guarantees:**
   - **PostgreSQL:** `SELECT ... FOR UPDATE` row-level locks serialize wallet debits, skips, scans, top-up reviews, and shared-pass spends.
   - **SQLite (local dev/tests):** `BEGIN IMMEDIATE` + WAL mode + `PRAGMA foreign_keys = ON`.
   - **Immutability Guards:** SQLAlchemy `before_update` and `before_delete` listeners forbid modifying/deleting `credit_ledger` rows (`before_update` forbids modifying `canteen_transactions`).

---

## 6. Hostel Student Working Flows (`student` role)

### 6.1 `My Meals` (`/meals`) — 4-Day Opt-Out Planning & Default `Eating`
```mermaid
stateDiagram-v2
    [*] --> Eating: Default for upcoming open meals
    Eating --> Skipped: Flip to Skip before cutoff (+₹30/45/20/45 credited)
    Skipped --> Eating: Flip back before cutoff (-exact credit reversed)
    Eating --> LockedEating: Cutoff passed (toggle disabled)
    Skipped --> LockedSkipped: Cutoff passed (no refund/entry)
    LockedEating --> Transferred: Transfer My Meal (before serving ends)
    LockedEating --> Scanned: Counter QR redeemed (locked permanently)
    Transferred --> LockedEating: Cancel unused transfer (before serving ends)
    Transferred --> Scanned: Recipient scans MT-... QR
```
- **Actionable 4-Day Window:** Today + next 3 calendar days, filterable by day tabs or `All 4 Days`.
- **Default `Eating`:** No forced "tap to confirm" friction — students flip to `Skip` only when opting out.
- **UI Clarity:** One cutoff line (`Skip before 4:30 pm IST`), exact serving time, Veg/Egg/Non-Veg indicator dots, smart live amber countdown **only inside the last 60 minutes**, and optimistic UI toggle (updates wallet/saved/skipped counters instantly, rolls back on server rejection).
- **Skip Reasons:** `going_home`, `eating_out`, `fasting`, `unwell_sick`, `exam_study`, `late_class_lab`, `menu_preference`, `other` (+ optional note). Picking **`unwell_sick`** alerts the Mess Manager for wellbeing follow-up and links to sick-care/infirmary support.
- **Skipping Removes Open Poll Votes:** Inside the same transaction, skipping a meal deletes any open Dish Poll vote the student cast for that meal.
- **Post-Cutoff `Transfer`:** Once cutoff passes (until serving ends), booked `Eating` students can tap **`Transfer`** (`POST /api/transfers`) to send a single-use **`MT-...`** QR code to a classmate's email. No money moves; sender's QR is blocked (`OPTED_OUT_BLOCK`), recipient sees the pass in `My QR` and receives a notification. Unused transfers can be cancelled before serving ends.
- **`Bulk Skip` ("Going Home"):** Pick a start and end meal inside the open 4-day window, inspect the meal breakdown (`3 Breakfast · 3 Lunch · ...`) and total credit preview (excluding already-skipped or transferred meals — zero double credits), and skip in one tap (`POST /api/meals/bulk-skip`). Choosing `Unwell / Sick` or `Fasting` surfaces an inline link to request a special diet plate in `Special Requests`.

### 6.2 `Weekly Menu` (`/weekly-menu`) — 7-Day Routine Reference
- Dedicated Monday–Sunday routine table on desktop and collapsible day cards on mobile (`All times in IST.`).
- Filter pills: **`All`** (actual week: Regular base + live Festive/Exam overrides shown once per day row), **`Regular`**, **`Special / Festive`**, and **`Exam Week`**.
- Highlights today's IST weekday with a tinted row, left accent bar, and `Today` pill. If today has a manager override while viewing `Regular`, shows a clickable notice pill linking to that mode.
- **Interactive `Student Poll` Badges:** Clicking a live poll badge navigates straight to `Dish Polls` (`Vote Live →`); clicking a closed flex-slot badge opens a viewport-portaled popover showing the default dish and candidate options with dietary tags.

### 6.3 `My Meal QR` (`/qr`)
- Auto-selects the active/upcoming meal session, renders compact signed `meal_qr` JWT + short backup pass code (`PM-...`) for poor-camera scenarios, clearly displays Name & Student ID, and lists received/sent `MT-...` meal transfer passes.

### 6.4 `Wallet & Guest Passes` (`/wallet`)
- Shows live `credit_ledger` balance (`SUM(delta_paise)`), monthly skipped count, non-punitive **no-show awareness** (`"This month you missed X booked meals (~Y kg food waste)"`, excluding meals created before account `createdAt` or transferred & redeemed by a friend), top-up request history, guest passes, and immutable ledger table (mobile cards + desktop table).
- **`Add Balance` Modal:** Quick Indian-comma chips (`+ ₹100`, `+ ₹200`, `+ ₹500`, `+ ₹1,000`, range `₹10–₹5,000`). Method-specific fields:
  - **UPI:** Mess UPI ID (1-tap copy) + 12-digit UTR/reference.
  - **Cash:** Counter payment note + optional receipt number.
  - **Bank Transfer:** Transfer instructions + Transaction Reference ID.
  - Balance updates **only after** Manager verification (creates `wallet_topups` request → manager approves → appends `wallet_topup` credit).
- **`Issue Guest Pass` Modal (`POST /api/guest-passes/range`):** Strictly 4 meal slots (`Breakfast ₹45`, `Lunch ₹60`, `Evening Snacks ₹30`, `Dinner ₹60`), `From → To` validity range (max 7 days), guest quantity stepper (`1–3`), auto-skips ended/post-cutoff today slots (auto-bumping `From` to tomorrow with notice), live formula (`1 day × ₹60 × 1 guest`), exact expiry timestamp, and dynamic pre-cutoff refund note. Generates scannable **`GP-...`** QR codes; cancellable for full refund before cutoff.

### 6.5 `Dish Choice Polls` (`/polls`)
- Segmented tabs: **`Live Polls (X)`** (default; only currently open IST polls, calm empty state when none live) and **`History (Y)`** (muted closed/finalized polls with slim bottom progress strips and aligned bottom tag row).
- **Rules:**
  - **Eating-Only Eligibility:** Only students marked `Eating` for the target meal may vote.
  - **Editable Until Close:** Students can change their vote while the poll window is open (optimistic UI with rollback).
  - **Auto-Finalization:** Clear winners with `auto_apply_winner = true` auto-apply when `closes_at` passes (via 30s background worker on non-serverless hosts + on-read checks in serverless); ties pause as **`Tie — Manager Pick Needed`**; zero-vote polls keep Option 1 / base menu.
  - **Dietary Tags:** Every dish option shows `Veg`, `Egg`, `Non-Veg`, `Veg / Egg`, or `Veg / Non-Veg` badges.

### 6.6 `Special Meal Requests` (`/requests`)
```mermaid
flowchart LR
    A["pending_approval (Student submits)"] -->|Manager accepts + sets price| B["awaiting_payment (Student notified)"]
    A -->|Manager declines + reason| R["rejected"]
    B -->|Student cancels| C["cancelled"]
    B -->|Student pays from wallet| P["paid (special_request_debit)"]
    P --> PR["preparing"] --> D["prepared"]
    P -->|Manager: not_prepared + reason| RF["refunded (exact refund)"]
    PR -->|Manager: not_prepared + reason| RF
```
- Supports **Off-Menu Dish**, **Fasting / Vrat Plate**, **Sick / Bland Diet**, and **Early/Late Meal Pack** (with dietary pills). Approved fasting/sick diet counts surface directly on the Manager's `Prep Board`.
- Wallet payment is **strictly quote-then-pay** (never charged before manager accepts), and unfulfilled paid requests **automatically refund the exact debit** with a mandatory explanation.

### 6.7 `Complaints & Care` (`/complaints`)
- **Student-Owned Resolution:** Managers can move issues to `in_review` (*In Progress*) or `action_taken` (*Action Taken*), **never** `resolved` (`422` enforced on API). Only the filing student can click **`Confirm & Resolve`** or **`Not Resolved / Follow Up`**.
- **Escalation SLA:** First response target **`24h`**; unresolved tickets **automatically escalate after 7 days** (`auto_7day_sla`) to `escalated_overdue`, write a `ComplaintEscalationLog`, notify both student and manager, and pin to the top of the manager queue.
  - **Level 1 — College Chief Warden:** Direct `tel:` / pre-filled `mailto:` links synced from Manager Settings.
  - **Level 2 — Government Portal:** One-click Copy Summary + direct link to **FS&CW Department, Government of Odisha** (`https://food.odisha.gov.in`).
- **Missed-Meal & Sick-Care Support (`/requests?section=care` / Care tab):**
  - `food_shortage` / `late_arrival_valid`: Compliant `Eating` students can request backup food or `missed_meal_compensation` credit (blocked for opted-out or already-checked-in meals; max 1 compensation per `(student, meal)`).
  - `sick_care_meal` / `first_aid_referral`: Light diet (khichdi, dal soup, toast, banana, ORS, warm milk) + urgent manager alert & infirmary referral. Includes one-tap **Suspected Food Poisoning (Urgent Referral)** shortcut.
- **Emergency Doctor & Medical Guide (`GET /api/welfare/medical-guide`):** Manager-editable Campus Emergency Doctor & infirmary details, verified 24×7 helplines (`108` Ambulance, `112` Emergency, `104` Odisha Health Helpline), food-poisoning red flags, and non-prescription supportive-care guidance with explicit medical disclaimer.
- **Charter (`PW-01`–`PW-04`):** Displays meal guarantee, hygiene/FSSAI alignment, immutable ledger commitment, and sick-care protocol.

### 6.8 `Account Settings` & `Notifications`
- **Account Drawer:** Initials avatar, Student ID pill, aligned 2-column read-only identity grid (*Managed by Mess Office*), monthly missed-meal stats strip, editable `Phone Number`, high-contrast **`Dietary Preference`** pills (`Veg`, `Non-Veg`, `Eggetarian`, `Jain` — syncs **immediately** to Manager `Accounts` and `Prep Board` counts for upcoming open meals), and `Change Password` with confirm field.
- **Notification Bell:** Color-coded icons (Red = overdue escalations/urgent, Amber = pending top-ups/requests, Green = resolved/surplus), `All / Unread / Urgent` filters, `Mark all read`, **`Clear all`**, relative timestamps with exact IST tooltip, and auto-expiring past cutoff reminders (demoted from active Urgent state once cutoff passes).

---

## 7. Day Scholar Working Flows (`day_scholar` role)

Completely isolated from hostel mess endpoints (`403` on meals, weekly menu, polls, special requests, complaints, transfers, wallet, guest passes):
1. **`Canteen QR Pass` (`/pass`):** Displays signed `canteen_qr` JWT (bound to `canteen_qr_version`) + manual short backup code **`CP-...`**, live balance, and strict status badge: **Green `Active`** (`≥ ₹50`), **Amber `Low Balance`** (`< ₹50`), **Red `Frozen` / `Empty`** (`₹0` dims QR with warning overlay).
2. **2-Step `Add Balance (Top-Up)`:** Pick `+ ₹100`, `+ ₹200`, `+ ₹500`, `+ ₹1,000` (or custom) → submit UPI Reference / UTR → Manager verifies & approves before balance credits (`Pending Top-Up` amber strip shown until reviewed).
3. **`Freeze / Unfreeze Pass` & `Rotate QR`:** Both protected by confirmation modals. Rotating increments `canteen_qr_version`, instantly invalidating old screenshots.
4. **`Share Pass` (`/share`):** Generate time-limited (`30 min`, `1 hr`, `4 hr`, `24 hr`), spending-capped (`₹1–₹5,000`, ≤ available balance), optional single-use **`CS-...`** share codes for friends with live expiry countdown and one-tap **`Revoke`**.
5. **`Transactions` (`/transactions`):** Clean append-only `canteen_transactions` ledger (`topup`, `canteen_scan`, `shared_scan`, `refund`).

---

## 8. Mess Manager / Admin Working Flows (`manager` role)

### 8.1 `Kitchen Prep Board` (`/prep`)
- 4 live slot cards for Today showing **Confirmed Eating**, **Skipped**, **Guest Passes**, **Not Responded**, and unified **Plates to Prepare**.
- Live **Dietary Counts** (`Veg`, `Non-Veg`, `Eggetarian`, `Jain`) recalculated directly from current student preferences + approved **Special Diet / Fasting** counts.
- **`Awaiting Response` Outreach:** Search by name/ID/room, compact scrollable view (`5` rows + `Show all`), one-tap **Message** (in-app alert + 30-min anti-spam cooldown + shareable SMS/WhatsApp text), **Call** (`tel:` link + logged attempt), **`Message All Pending`**, or **Quick Mark (`Eating` / `Skip`)** on verbal confirmation. Collapses cleanly post-cutoff.
- **`Donate Food` & Surplus Pool:** Disabled/collapsed prior to meal serving start (prevents accidental early alerts); tracks live `unclaimed_plates` (`plates_to_cook - checked_in_count`). Multi-select recipients (`NGO Volunteers`, `Workers & Staff`, `Families in Need`), `+5 / +10 / +20` plate increment chips, pre-filled Manager contact & `Default Pickup Gate`, `Veg / Non-Veg / Mixed` tag, pickup deadline, status workflow (`alerted → claimed → distributed`), and **1-tap WhatsApp share** message.

### 8.2 `Counter QR Scanner` (`/scanner`)
- Full-viewfinder payment-app style UX (`1.0x` rear camera, continuous auto-focus, no zoom slider clutter).
- **Dual Engine:** Uses browser-native **`BarcodeDetector` API** (Chrome Android, ultra-fast) with automatic **`html5-qrcode` fallback**, decoding strictly `QR_CODE`.
- **Queue Speed & Safety:** Camera stays running continuously between students; **3-second duplicate cooldown**; instant Green check + chime + haptic buzz (or Red alert + buzz for invalid/used/opted-out/frozen passes); **1.5s auto-reset**; floating **Flash/Torch** and **Upload Photo** (`scanFile`) buttons; auto-uppercased manual Pass Code drawer (`PM-...`, `GP-...`, `MT-...`, `CP-...`, `CS-...`) submitting on `Enter` and auto-refocusing; camera-denied fallback with `Retry Camera` + `Upload Photo`; desktop **Recent Scans** list + live counter (`Scanned: X / Y`); offline amber *"Reconnecting…"* notice.
- **Two Modes:**
  1. **Hostel Meal QR:** Verifies student (`meal_qr` / `PM-...`), guest (`GP-...`), or transfer (`MT-...`) atomically (replay/screenshot returns `DUPLICATE_SCAN` with `Already scanned at HH:MM`). Opted-out scans return `OPTED_OUT_BLOCK` with optional **Emergency Walk-in** override (debits penalty if configured).
  2. **Canteen QR Pass:** Scans Day Scholar `canteen_qr` / `CP-...` or shared `CS-...` pass and opens fast **Quick-Deduct** pad (`₹20`, `₹40`, `₹60`, `₹100` presets + custom amount), validating balance & shared-pass cap atomically.

### 8.3 `Dish Polls` (`/polls`)
- `+ Create Poll` modal supporting nightly `6–10 PM IST` polls and `24h` / `48h` **Flex Slot** polls up to 7 days ahead (plus `weekly_swap` polls to replace low-rated base dishes).
- Per-poll `auto_apply_winner` toggle, optional `Veg / Egg / Non-Veg` tags per option, **Edit** (options lock once votes begin), **Close Now** (`Closed Early` badge), **Delete** (confirmation modal), **Tie-Breaker Picker**, and 1-click **`Apply Winner to Menu`** (disables as `Applied to Menu ✓` only once synced).

### 8.4 `Requests & Top-Ups` (`/requests`)
- Two live-badged tabs: **`Special Dishes (X)`** and **`Top-Up Approvals (X)`** with `Pending / Approved / Declined / All` filters and daily top-up summary bar (`Pending`, `Approved Today ₹`, `Declined`).
- Displays **Student ID** and **Role pill** (`Hostel Student` / `Day Scholar`) beside every name (prevents mis-crediting duplicate names), copyable **UTR / Reference**, distinct status styling (Green `+₹` strictly for approved; Amber for pending; muted strikethrough without `+` for declined), preset decline chips (`Payment not received`, `Invalid UTR`, `Duplicate request`, `Wrong amount`) + custom reason (min 5 chars), and audit footer (`Approved by MGR-DEMO-01 · 6:32 pm`).

### 8.5 `Complaints & Care` (`/complaints`)
- Live-counted filter pills (`All`, `Active`, `Escalated`, `Resolved`) sorted `Escalated` & `High/Urgent` first; SLA countdown shifts Amber (`≤ 2d left`) → Red (`Escalated · 7d+ overdue`).
- Manager actions: **`Mark In Progress`**, **`Action Taken`**, **`Post Update`** (clears textarea, disabled when empty, stamped with Manager ID + timestamp). API enforces `422` if a manager tries to mark `resolved`.
- Collapsible Level 1 / Level 2 escalation strip synced with Manager Settings; dedicated `Missed Meal & Care` queue to approve backup meals or issue verified `missed_meal_compensation`.

### 8.6 `Forecast & Waste Analytics` (`/analytics`)
- **Batched 6-Query 4-Week WMA Forecaster:** Weights past 4 matching `(weekday, meal_type)` sessions (`0.40, 0.30, 0.20, 0.10`), applies `exam_week` (`0.95`) and `holiday` (`0.60`) adjustments, cold-start `85%` fallback, and **Smart No-Show Buffer** (recommends trimming ~85% of observed no-show rate, capped at `20%`, toggleable via `Apply to Prep`).
- **SQL-Bounded Range Filter:** `7 Days / 30 Days / All Time` updates KPIs and Recharts visualizations (`7-Day Demand Forecast`, `Food Waste Trend (%)` with dashed `5% Target` line, and `Top Most-Skipped Meals` with `Run Poll →`).
- **Log Post-Meal Waste:** Live auto-calculated `Waste %` pill (Green `<5%`, Amber `5–10%`, Red `>10%`) + reason chips (`Rainy evening`, `Exam week`, `Low turnout`, `Taste issue`).

### 8.7 `Menu Schedule` (`/menu`)
- View & edit 7-day meal items, dietary options, and day tags; 1-click preset apply (**Regular Odisha Week**, **Exam Week**, **Festive / Campus Special** for single day or full week); toggle/link slots directly to **Dish Polls**.

### 8.8 `Accounts & Provisioning` (`/users`)
- Filter pills with live counts (`All (X)`, `Hostel Students (X)`, `Day Scholars (X)`, `Managers (X)`).
- Table status badges: **Green `Active`**, **Amber `Reset Pending`** (`must_change_password`), **Red `Frozen`**.
- **Create / Edit / Reset Password:** Read-only `Student ID` on edit; `Account Type` toggle dynamically shows/hides Block & Room; password reset sets `must_change_password = true` with 1-click **Copy Credentials**; row-level `Freeze / Unfreeze`; permanent `Delete` moved to secondary menu with confirmation modal (**blocks deletion if wallet/canteen balance > `₹0`**).
- **Bulk CSV Import (`POST /api/manager/users/import-csv`):** Downloadable sample template (`student_id,name,role,phone,initial_password`), row-level validation, skips duplicates/invalid rows, returns created vs. skipped summary.

### 8.9 `PDF Report Exports` (`Export PDF` Modal)
Built with a **zero-dependency pure-Python PDF 1.4 writer** (`GET /api/manager/reports/export-pdf`) generating print-ready A4 reports with emerald headers, KPI boxes, and paginated tables:
1. **`meals_polls`:** Meal Counts & Poll Summary (scheduled slots, headcounts, check-ins, poll winners).
2. **`canteen_ledger`:** Canteen QR Pass & Top-Up Ledger (Day Scholar top-ups, counter scans, shared passes).
3. **`issues_sla`:** Issues & 7-Day Escalation Log (complaint queue, age in days, overdue escalations, resolutions).
4. **`executive_summary`:** Non-PII Dean / Principal Executive Summary (KPIs, cooked/leftover, meal ratings, active/overdue grievances, donations, inventory/low-stock/expiring, methodology & privacy disclosures).

### 8.10 `Manager Settings` Drawer
- Operational config synced across PDF headers, Donate Food modal, and Complaints & Care: **Mess / Canteen Name**, **Default Pickup Gate**, **Chief Warden Contact** (Name/Phone/Email), **Campus Emergency Doctor / Infirmary** (Name/Phone/Email/Location), **Notification Toggles** (`7-Day Escalations`, `New Complaints`, `Top-Up Requests`), `Change Password`, and **`Sign Out All Devices`**.

---

## 9. Database Schema (30 Tables) & Performance Architecture

### Database Tables (`backend/app/models.py`)
| Domain | Tables |
| :--- | :--- |
| **Accounts & Settings** | `users`, `escalation_settings`, `dean_notification_preferences`, `admin_audit_logs` *(append-only)* |
| **Menus & Attendance** | `meals`, `meal_preferences`, `meal_checkins`, `meal_confirmation_nudges` |
| **Wallets & Ledgers** *(immutable)* | `credit_ledger` *(append-only)*, `wallet_topups`, `canteen_transactions` *(append-only)*, `monthly_bills` *(auto-updated)* |
| **Passes & Food Rescue** | `guest_passes`, `meal_transfers`, `canteen_shared_passes`, `issued_pass_codes` *(unique 4-digit)*, `surplus_alerts`, `waste_logs` |
| **Polls & Custom Meals** | `meal_polls`, `meal_poll_options`, `meal_poll_votes`, `special_requests` |
| **Accountability & Alerts** | `complaints`, `complaint_escalation_logs`, `missed_meal_care_requests`, `notifications` |
| **Quality, Inventory & Safety (v1.1)** | `meal_ratings`, `ingredients`, `inventory_transactions`, `hygiene_logs` |

### v1.1 Audit Hardening & Institutional Modules Added
- **Security & Financial Integrity:** In-memory sliding-window login rate limiter (`10` failures / `60s` per IP + identifier → `429`), immediate JWT revocation via `token_version` bump on account freeze & password reset, `ALLOW_DIRECT_CANTEEN_TOPUP` production guard (defaults `false` when `VERCEL` is set, returning `403`), and append-only `admin_audit_logs`.
- **Dean / Principal Executive View (`/executive`):** Strictly non-PII read-only oversight (`dean` role + managers) with Daily/Weekly/Monthly filters, anonymized student engagement totals, Hostel Block Comparison, **Food Waste Impact Calculator** (labelled estimates), **Before & After** comparison, **7-Step Interactive Walkthrough**, Audit Log viewer, and **`executive_summary` A4 PDF Export**.
- **Student Meal Ratings:** 1–5★ overall + 6 category ratings strictly gated behind verified `MealCheckin` (unique per `(user_id, meal_id)`), anonymous aggregates, and low-rated dish detection for Dish Polls.
- **Inventory, Smart Procurement & Food Safety (`/inventory`):** Tracks stock, reorder thresholds, suppliers, expiry dates, `purchase`/`consumption`/`wastage`/`adjustment` ledger transactions (overdraw blocked), daily low-stock/expiring alerts, forecast-linked procurement estimates, daily 8-point hygiene checklist, and Peanut/Dairy/Gluten/Egg/Soy allergen matrix (`GET /api/menu/allergens`) plus donation food-safety handover check.
- **Transparency & UX Fixes:** IST month boundary fix for skipped-meal counts, `is_poll_slot` surfaced on `UpcomingMealOut`, Prep Board confirmed-vs-estimated formula note & live `dietary_counts` chips, Analytics `Actual vs Booked Turnout` & `Waste by slot`, Wallet monthly summary + CSV Statement export + simulated-payment notice, Complaint optional 1–5★ resolution rating & explicit external FS&CW portal label, mobile `Freeze/Unfreeze` instead of direct `Delete`, and batched `GROUP BY` PDF export (fixing N+1 queries).

### Key Performance & Reliability Optimizations (Measured in Production Build)
- **Lean Initial Bundle:** `index.html` preloads strictly `index` + `vendor-react` (**`329.90 kB` raw / `98.63 kB` gzip**). Heavy modules load strictly on demand: `html5-qrcode` (`375.84 kB`) only inside `QR Scanner`, `recharts` (`407.30 kB`) only inside `Analytics`, `qrcode.react` (`16.69 kB`) off initial load, and all 9 modals lazy-loaded when opened.
- **Zero Duplicate Fetches:** Token-scoped SWR in-memory cache (`staleTime`: `15s` notifications, `30s` ops, `60s` analytics, `5m` weekly menu, `30m` static reference; `gcTime`: `15m`) with in-flight request deduplication, hover/focus chunk + data prefetching, optimistic UI with rollback, and targeted per-mutation invalidation.
- **Measured Impact:** Day Scholar cold API calls dropped `9 → 4` (`0` duplicates); repeat `My Meals` switch fires **`0`** API calls; Manager repeat `Prep Board` calls dropped `7 → 3`.
- **Composite DB Indexes:** `ix_users_role`, `ix_waste_logs_created`, `ix_meal_polls_status_date`, `ix_special_requests_status_date`, `ix_notifications_user_read_created`, `ix_complaints_status_created`, `ix_wallet_topups_status_created`, `ix_canteen_shared_status_expires` — auto-created idempotently via `init_db()`.
- **Test Coverage:** `45 passed` automated backend tests covering auth, login rate limiting, JWT revocation on freeze/reset, `ALLOW_DIRECT_CANTEEN_TOPUP` guard, cutoffs, concurrency, ledgers, polls, presets, guest pass ranges, transfers, canteen QR passes, 4-digit non-repeatable pass codes, auto-attendance & monthly auto-billing, complaints/7-day SLA, care requests, meal ratings, inventory/procurement/hygiene/allergens, Dean settings + custom IST range + non-PII RBAC + `executive_summary` PDF, reset script, and route isolation.
- **Final Release Additions (v1.2 — Dec 25, 2026):** Unique non-repeatable 4-digit pass codes (`issued_pass_codes`), auto-attendance & info-only monthly auto-billing (`monthly_bills`, missed counts aligned to `user.created_at`), institutional Dean Settings (`dean_notification_preferences` + custom IST date range), `BCA25-`/`BCS25-`/`BBA25-` student ID format hints, and idempotent privacy-safe campus seed ([`scripts/seed_realistic_campus.py`](./scripts/seed_realistic_campus.py)) with 15 pantry items stocked for 7 days.

---

## 10. Items for Dean Review & Recommended Next-Phase Enhancements

This section lists **policy decisions needing Dean sign-off** and **honest current limitations** that should be prioritized before full campus-wide rollout.

### A. Policy Questions for Dean Sign-Off
1. **Pricing & Rebates:** Confirm whether current default skip credits (`₹30 / ₹45 / ₹20 / ₹45`) and guest pass prices (`₹45 / ₹60 / ₹30 / ₹60`) match the college's actual mess tender contract.
2. **Cutoff Windows:** Confirm `10:00 PM` (prev night Breakfast), `9:00 AM` (Lunch), `2:30 PM` (Snacks), `4:30 PM` (Dinner), and weekend Breakfast hours (`8:00 AM – 10:00 AM`).
3. **Monthly Rebate Cap / Minimum Mess Attendance:** Should there be a monthly minimum number of meals a hostel resident must eat (or maximum rebate cap) to preserve mess contractor sustainability?
4. **Escalation Contacts & SLA:** Confirm the official **Chief Warden**, **Deputy Warden**, and **Campus Emergency Doctor** contacts, plus whether **24h first response / 7-day auto-escalation** aligns with institutional grievance regulations.
5. **No-Show Policy:** PlateWise currently uses a **non-punitive awareness nudge** (zero fines) plus peer transfers & NGO donation alerts. Should repeated unexcused no-shows (e.g., 5+ in a month) trigger counseling/warden notification, or remain awareness-only?
6. **Guest & Day Scholar Canteen Limits:** Confirm max guest passes per day (`3`), max validity range (`7 days`), and Day Scholar `Low Balance` threshold (`₹50`).
7. **Wallet Balance Refund / Settlement Policy:** Define semester-end settlement rules (carry forward vs. hostel fee adjustment vs. refund upon graduation/checkout).
8. **Food Donation Liability / NGO MOU:** Approve partner NGO list, pickup gate protocols, food safety temperature/time cutoff rules before handing over surplus food.
9. **Separate Kitchen Counters & Allergens:** Confirm dedicated Veg/Non-Veg utensils/counters, Jain no-onion/garlic workflow, and common allergen labeling (nuts, dairy, gluten, egg, soy).

### B. Current Technical Limitations & Recommended Additions (Priority Order)
| Priority | Gap / Enhancement | Why It Matters for Campus Scale |
| :---: | :--- | :--- |
| **P0** | **Official Payment Gateway Webhook (Razorpay / Campus UPI Intent)** | Top-ups currently rely on manual UTR entry + manager approval. Integrating signed payment webhooks eliminates manual verification labor and fraud risk. |
| **P0** | **Automated Server-Side Backups & Restore Runbook** | Schedule automated daily Neon PostgreSQL point-in-time snapshots + test quarterly restores before moving real student funds onto the ledger. |
| **P0** | **Permanent Cloud File Storage for Attachments (S3 / Vercel Blob)** | Currently, receipt screenshot names in `Add Balance` / complaint photo inputs are handled client-side without permanent server-side object storage. Adding presigned uploads enables real receipt & hygiene photo evidence in audits. |
| **P1** | **Automated SMS / WhatsApp Business / Email Alerts** | Unresponsive meal nudges, overdue SLA escalations, and food-rescue alerts currently use in-app notifications plus click-to-share `wa.me` / `sms:` / `mailto:` links. Server-side email/WhatsApp delivery guarantees students/wardens see urgent alerts even when the app is closed. |
| **P1** | **Multi-Hostel / Multi-Mess Support (`hostel_id` Tenancy)** | Currently scoped to one mess (`Main Hostel Mess`). Colleges with separate Boys/Girls/PG blocks or multiple dining halls need block-scoped managers, menus, and prep boards. |
| **P1** | **Academic Calendar & Holiday Sync** | Automatically switch dates into `Exam Week` or `Holiday` / `Festive Special` modes from the college academic calendar instead of manual Manager toggles. |
| **P1** | **Distributed Rate Limiting (Redis / Upstash)** | An in-memory sliding-window login limiter (`10` failures / `60s` per IP + identifier → `429`) is active in v1.1. On multi-replica serverless deployments, move counters to Redis/Upstash for consistent enforcement across instances. |
| **P1** | **Turn-Off Demo Flag & Secret Rotation Checklist** | Set `VITE_SHOW_DEMO_LOGIN=false`, remove demo accounts via clean provisioning, and rotate `PLATEWISE_SECRET_KEY` before live student onboarding. |
| **P2** | **Offline-First Counter Scanner Queue** | Currently shows an amber *"Reconnecting…"* notice on weak Wi-Fi. Adding an IndexedDB offline scan queue with conflict-safe sync would keep dining-hall lines moving during brief campus network outages. |
| **P2** | **Provision Official Dean / Warden Accounts** | The read-only `dean` role and `/executive` dashboard (with `executive_summary` PDF) are implemented in v1.1; provision official college credentials once approved by administration. |
| **P2** | **Nutritional Estimates & Verified Recipe Allergens** | Keyword-derived allergens (`Peanut`, `Dairy`, `Gluten`, `Egg`, `Soy`) and 1–5★ post-check-in meal ratings are active in v1.1. Adding kitchen-verified kcal/protein profiles and exact vendor-certified allergen specs is recommended for full medical safety. |
| **P2** | **Biometric / RFID / College ID Card Integration** | Optional hardware reader support alongside QR codes for peak lunch rush queues. |
| **P2** | **Automated Serverless Cron for Polls & 7-Day SLA** | On Vercel serverless deployments, auto-finalization and 7-day SLA checks currently run on read/access. Adding a scheduled Vercel Cron (`/api/cron/maintenance`, e.g., every 10–15 min) guarantees timely escalation alerts even during zero-traffic periods. |
| **P2** | **Unused Vercel Env Cleanup** | Remove legacy `PLATEWISE_ONETIME_RESET_TOKEN` from Vercel Production env vars in the Dashboard (its endpoint is already deleted and returns `404`). |
| **P3** | **Automated Frontend Linting, TypeScript & CI/CD E2E Gate** | Add ESLint + optional TypeScript migration + Playwright CI workflow running on every PR before production deploys. |
| **P3** | **Regional Language Support (Odia / Hindi / English)** | Useful for kitchen cooks, mess workers, and support staff navigating `Prep Board`, `Scanner`, and `Donate Food` on mobile. |

---

## 11. Related Repository Files
- [`README.md`](./README.md) — Developer setup, environment variables, and deployment instructions.
- [`platewise_design_system.md`](./platewise_design_system.md) — *Fresh Emerald & Warm Stone* UI tokens, typography, and motion guidelines.
- [`scripts/reset_demo.py`](./scripts/reset_demo.py) — Safe, explicit (`--yes`) database reset & demo-seed CLI (never runs automatically on startup).
- [`backend/app/schedules.py`](./backend/app/schedules.py) — Single source of truth for IST meal windows, cutoffs, pricing, and poll schedules.
- [`backend/app/menu_presets.py`](./backend/app/menu_presets.py) — Canonical Odisha 7-day Regular, Exam Week, and Festive / Campus Special menus.
