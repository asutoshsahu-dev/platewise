# PlateWise

[![Live App](https://img.shields.io/badge/Live%20App-platewisemess.vercel.app-059669.svg)](https://platewisemess.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669.svg)](./LICENSE)
[![Vercel](https://img.shields.io/badge/Deployed%20on-Vercel%20Services-000000?logo=vercel)](https://platewisemess.vercel.app)

> **Final Release (v2.1 — December 25, 2026) · Live at [platewisemess.vercel.app](https://platewisemess.vercel.app)** — Hostel/PG Meal Opt-Out Ledger, Unique 4-Digit Anti-Ghosting QR Scanner, Day Scholar Canteen QR Pass, Auto-Updated Monthly Billing, Kitchen Demand Forecaster, 7-Day Pantry Inventory, Food Safety Hygiene Logs, Daily Menu Polls, Grievance Escalation & Non-PII Dean Executive Dashboard.

**Full Documentation:** [`PLATEWISE_COMPLETE_PROJECT_DOCUMENTATION.md`](./PLATEWISE_COMPLETE_PROJECT_DOCUMENTATION.md) · [`PLATEWISE_DEAN_REVIEW.md`](./PLATEWISE_DEAN_REVIEW.md) · [`platewise_design_system.md`](./platewise_design_system.md)

### Final Release Highlights (v2.1)
- **4-Digit Non-Repeatable Pass Codes (`issued_pass_codes`):** Unique CSPRNG 4-digit numeric codes (`0000`–`9999`) for Hostel Meal passes, Guest passes, Meal Transfers, Day Scholar Canteen passes, and Shared passes; retired immediately after scan/revoke/rotation (Day Scholar code auto-rotates after every scan).
- **Auto-Attendance & Info-Only Monthly Auto-Billing (`monthly_bills`):** Scanning marks `MealCheckin` + `eating` preference atomically and updates monthly statements (`Accruing` → auto-`Finalized` at month-end). Hostel bills show as an info summary (regular meals do not deduct from the credit wallet), with missed counts aligned to `user.created_at`.
- **4-Role RBAC Including Read-Only Dean (`/executive`):** Institutional Dean settings (`dean_notification_preferences`), custom IST reporting date ranges, PII-redacted audit logs, Impact Calculator, Before/After comparison, and `executive_summary` A4 PDF export.
- **Inventory, Smart Procurement, Ratings & Hygiene (`/inventory`):** 15 pantry items with 7-day stock tracking, low-stock/expiry alerts, WMA procurement estimates, 8-point shift hygiene checklists, keyword allergen tags, and post-check-in anonymous meal ratings.
- **ID Format & Safe Demo Roster:** Student ID placeholders/templates follow `BCA25-XX`, `BCS25-XX`, and `BBA25-XX`. Demo logins (`HS-DEMO-01`, `DS-DEMO-01`, `MGR-DEMO-01`, `DEAN-DEMO-01`) sit alongside synthetic campus seed data via [`scripts/seed_realistic_campus.py`](./scripts/seed_realistic_campus.py) (zero real personal/parent phone numbers).
- **Verified Status:** `45 passed` backend pytest tests · `vite build` (`4.10s`) · `0` Vercel production error logs.

Built with **FastAPI + SQLAlchemy + Neon PostgreSQL (`psycopg` v3) / SQLite** on the backend and **React (Vite) + Tailwind CSS v4** on the frontend, deployed together on one domain via **Vercel Services (Beta)** in `sin1`, following the *Fresh Emerald & Warm Stone* design system in [`platewise_design_system.md`](./platewise_design_system.md).

---

## Key Features

### Core Meal & Wallet Engine
- **Admin/Manager-Only Provisioning & 3-Role Login:** Public student self-signup is disabled (`POST /api/auth/register` returns `403`), and demo mode is completely removed. Managers/Admins provision **Hostel Student** (`student`) and **Day Scholar** (`day_scholar`) accounts from `Users` (`POST /api/manager/users`) with unique `student_id`, initial password, optional phone/block/room/`diet_preference`, and optional opening Canteen Pass balance. The login screen offers 3 role tabs (**Hostel Student**, **Day Scholar**, **Manager**) with server-side `expected_role` verification. Users can click their profile button in the header to edit details, optional **`diet_preference`** (`veg`, `non_veg`, `eggetarian`, `jain`), and change password (`POST /api/auth/change-password`).
- **Day Scholar Canteen QR Pass (`day_scholar` role):** Strictly separated from Hostel Mess screens (`Meals`, `Polls`, `Requests`, `Complaints`, `My QR`, `Wallet` return `403` for Day Scholars). Includes a scannable `canteen_qr` JWT pass bound to `canteen_qr_version`, Green (`Active`) / Amber (`Low Balance < ₹50`) / Red (`Frozen` / `Empty`) pass status, instant **Freeze / Unfreeze** and **Rotate QR** (invalidating old screenshots), quick/custom **Add Balance** top-ups, revocable **Share Pass** codes (`CS-...`, spending-capped, time-limited, optional single-use), and an append-only `canteen_transactions` ledger (`before_update`/`before_delete` guards). Managers can redeem owner QRs and `CS-...` codes directly from `Scanner` (`Canteen QR Pass` mode).
- **Date Windows & Privacy-by-Design Meal Planning:** Student `Meals` (`GET /api/meals/upcoming`) strictly displays **Today + next 3 days (4 days total)** — **`Eating / Skipping` is immediately open for all 4 days** and locks individually at each meal's own `cutoff_at` (e.g., tomorrow's Breakfast locks tonight at `10:00 PM IST`, day-after locks tomorrow night at `10:00 PM IST`). Manager `Prep Board`, `Menu Manager` (`GET /api/manager/meals`), and `Demand Forecast` (`GET /api/manager/forecast?days=7`) default to **7 days (Today + next 6 days)** (`?scope=all` available for past-meal waste logging). By design, PlateWise **does not collect religion or other sensitive personal data** — kitchens only use optional `diet_preference` (`Veg`, `Non-Veg`, `Eggetarian`, `Jain`) and `meals.dietary_options` for meal planning, while existing `day_tag` (`normal`, `exam_week`, `holiday`) handles turnout shifts in the forecaster.
- **Strict UTC Cutoff Enforcement:** Students toggle `Eating` ↔ `Skipping` before `cutoff_at`. The backend strictly enforces `UTC_NOW < meal.cutoff_at` (`403 Forbidden` at or after cutoff, including exact equality) with timezone-aware UTC storage on both PostgreSQL and SQLite (`UTCDateTime`).
- **Structured Skip Reasons & Wellbeing Alerts:** Skipping lets students pick a reason (`going_home`, `eating_out`, `unwell_sick`, `fasting`, `exam_study`, `late_class_lab`, `menu_preference`, `other`) plus an optional note. Picking `unwell_sick` triggers a manager wellbeing notification and points the student to sick-care/infirmary support.
- **Immutable Integer-Paise Credit Ledger:** Append-only `credit_ledger` table storing all money in integer paise (`4500` = `₹45.00`). Balance is always `SUM(delta_paise)` with ORM `before_update`/`before_delete` guards, idempotent no-op repeat toggles, exact net-credit reversals (safe even if `credit_value_paise` changes), post-check-in preference locks, and a non-negative wallet invariant.
- **Transaction Types:** `opt_out_credit`, `opt_in_reversal`, `guest_pass_debit`, `guest_pass_refund`, `walkin_penalty`, `special_request_debit`, `special_request_refund`, `missed_meal_compensation`, `wallet_topup`.
- **Add Balance / Wallet Top-Ups (`Wallet` → `Add Balance`):** Student accounts submit UPI / cash / bank-transfer top-up requests (`₹10.00`–`₹10,000.00`, optional UTR/receipt note) that managers verify before appending `wallet_topup` credits (`Requests` → `Wallet Top-Up Approvals`).
- **Concurrency Safety:** Uses `SELECT ... FOR UPDATE` on PostgreSQL and `BEGIN IMMEDIATE` + WAL mode + `PRAGMA foreign_keys=ON` on SQLite so concurrent double-skip, double-spend, and double-scan races are serialized.

### Kitchen, Guests & Analytics
- **Guest Meal Passes:** Students spend earned credits to issue single-use guest passes with scannable QR codes (`GP-...`) and can cancel/refund before cutoff.
- **Counter QR Scanner (Hostel & Canteen, Mobile-Ready):** Live WebRTC camera scanner (`html5-qrcode`) with a React-isolated mount container, responsive `qrbox`, automatic rear-camera `getCameras()` fallback, iOS Safari `playsinline`/`muted`/`autoplay` handling, **`Scan Photo` native camera fallback** (`capture="environment"` + `scanFile`), and manual code/JWT fallback. Supports both **Hostel Meal QR** and **Canteen QR Pass** modes, returning icon-paired high-contrast banners: `VERIFIED` (green), `OPTED_OUT_BLOCK` (red, with optional emergency walk-in penalty debit), and `DUPLICATE_SCAN` (amber).
- **Live Kitchen Prep Board & Unresponsive Student Confirmations:** Displays all **4 of today's meal slots** (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`) with neutral stone meal badges, clear active selection ring (even on closed slots), and live **`Confirmed Eating`**, **`Confirmed Skipping`**, **`Not Responded`**, **`Active Guest Passes`**, and **`Plates to Prepare`** counts (`GET /api/manager/today-prep`). While cutoff is open, managers can send **in-app confirmation alerts** (single or **`Message All Pending`** with 30-min anti-spam cooldown plus ready-to-share `sms:` / `wa.me` text), log **confirmation calls** (`tel:` link), or **Quick Mark (`Eating` / `Skip`)** right from the board (`meal_confirmation_nudges`). Once cutoff passes, unresponsive students collapse cleanly into a compact **`X No-Responses · Cutoff Passed`** accordion. Students receive a compact 1-line banner & inline bell buttons (`I'm Eating` / `Skip Meal`) to close the loop in 1 tap.
- **Batched WMA Demand Forecaster, Smart No-Show Buffer & Waste Analytics:** 4-week Weighted Moving Average (`0.40, 0.30, 0.20, 0.10`) over matching `(weekday, meal_type)` sessions batched into **6 flat SQL queries** (zero N+1 round trips) with `exam_week` (`0.95`) / `holiday` (`0.60`) factors, `85%` cold-start baseline fallback, and **Smart No-Show Buffer** (analyzes actual QR check-ins vs booked headcount and conservatively recommends trimming ~85% of average no-show rate, capped at `20%`), plus post-meal `cooked_kg`/`leftover_kg` logging and Recharts visualizations.
- **No-Show Rescue Suite (Zero Fines):**
  - **Last-Minute Meal Transfer (`Transfer My Meal`):** Post-cutoff (before serving ends), booked `Eating` students can pass their meal plate to a friend (`student` email) with zero refund/debit (`MT-...` single-use QR pass). The sender's original QR is blocked (`OPTED_OUT_BLOCK`), recipients get a notification and scannable pass in `My QR`, and unused active transfers can be cancelled before serving ends.
  - **Surplus Pool & Staff/NGO Alerts (Last 30 Mins):** `Prep Board` tracks live `unclaimed_plates` (`plates_to_cook - checked_in_count`) and highlights the last 30 mins of serving. Managers send alerts to hostel guards/housekeeping staff or local food-rescue volunteers (e.g. Robin Hood Army), track `alerted` → `claimed` → `distributed`, and copy a ready-to-share WhatsApp/SMS rescue message.
  - **Gentle No-Show Nudge:** Non-punitive monthly awareness stat inside `Meals`, `Wallet`, and `Account Settings` (`"This month you missed X booked meals (~Y kg food waste)"`, estimated at `0.30 kg/plate`; meals transferred & scanned by a friend never count as no-shows).

### Student Voice, Special Meals & Accountability
- **Dish Choice Polls (`Polls` tab):** Open **1 day before serving (`6:00 PM – 10:00 PM IST`, 4 hrs)** for **tomorrow's** 4 meals (`GET /api/polls?scope=today`; managers can toggle `All Poll History` via `?scope=all`). **Only students marked `Eating` for that meal can vote** — skipping blocks voting (`403`) and automatically removes any existing open vote for that meal inside the same transaction. **After `closes_at`, clear top-voted winners are auto-approved automatically** (via a 30s background worker plus on-read checks in `/api/polls`, `/api/meals/upcoming`, and `/api/manager/meals`), updating the matching `Meal` menu and notifying students (`auto_closed=True`); exact ties remain locked for manager tie-break with a one-time alert. Live IST time is synced from `GET /api/time` with automatic boundary refresh.
- **Standard Indian Hostel Meal & Poll Timings (`IST` / `Asia/Kolkata`, `GET /api/schedules/standard`):**

  | Meal | Serving Window | Opt-Out Cutoff (4-Day Window Open Now) | Dish Choice Poll (1 Day Before) | Total |
  | :--- | :--- | :--- | :--- | :--- |
  | **Breakfast** | 7:30 AM – 9:30 AM (Weekends: 8:00 AM – 10:00 AM) | 10:00 PM (previous night) | 6:00 PM – 10:00 PM (1 day before) | 4 hrs |
  | **Lunch** | 12:30 PM – 2:30 PM | 9:00 AM (same day) | 6:00 PM – 10:00 PM (1 day before) | 4 hrs |
  | **Evening Snacks** | 5:00 PM – 6:00 PM | 2:30 PM (same day) | 6:00 PM – 10:00 PM (1 day before) | 4 hrs |
  | **Dinner** | 8:00 PM – 10:00 PM | 4:30 PM (same day) | 6:00 PM – 10:00 PM (1 day before) | 4 hrs |
- **Paid Special Meal Requests (`Requests` tab):**
  1. Student submits a custom dish request (`pending_approval` → notifies managers).
  2. Manager accepts with a rupee price (`awaiting_payment` → notifies student) or declines with a required reason (`rejected`).
  3. Student pays atomically from their wallet (`paid` → `special_request_debit`, non-negative balance guard).
  4. Manager prepares (`preparing` → `prepared`) **or** marks **`not_prepared` with a required reason**, automatically refunding the exact debit (`special_request_refund`) and notifying the student with why the meal wasn't made and the refunded amount.
- **In-App Notifications:** Bell dropdown with unread count badge, click-to-navigate (`Polls`, `Requests`, `Complaints`), mark read / mark all read, and per-tab unread badges.
- **Complaints, Student-Controlled Resolution & 7-Day SLA Auto-Escalation (`Complaints` tab):**
  - **Student-Owned Resolution:** Managers can only mark issues **`In Progress`** (`in_review`, Amber) or **`Action Taken`** (`action_taken`, Blue) — marking `resolved` is blocked on both UI and API (`422`). Only the student who filed the issue can click **`Confirm & Resolve`** (`resolved`, Green) or **`Not Resolved / Follow Up`** (reopens with note).
  - **7-Day Auto-Escalation SLA:** Each open ticket displays a subtle age/SLA countdown (`Open Xd · Yd left`). After 7 days unresolved, PlateWise automatically transitions it to **`Escalated (Overdue)`** (Red), writes a `ComplaintEscalationLog` entry (`auto_7day_sla`), notifies managers + student, and pins it to the top of the manager queue (manager responses never clear an escalated flag).
  - **Level 1 — College Chief Warden:** Editable phone, email, and SLA window (`24h` default) stored in `escalation_settings` with direct `tel:` and pre-filled `mailto:` links.
  - **Level 2 — Government Portal:** Direct escalation card and one-click **Copy Summary** button for the **Food Supplies & Consumer Welfare Department (FS&CW), Government of Odisha** portal (`https://food.odisha.gov.in`).
- **Manager PDF Data Export (`Prep` / `Analytics` → `Export PDF`):** Zero-dependency pure-Python PDF 1.4 generator (`GET /api/manager/reports/export-pdf`) exporting print-ready A4 reports with emerald header, KPI boxes, and paginated tables for **Meal Counts & Poll Summary** (`meals_polls`), **Canteen QR Pass & Top-Up Ledger** (`canteen_ledger`), and **Issues & 7-Day Escalation Log** (`issues_sla`) over any IST date range.
- **Missed-Meal Care, Sick-Care / Emergency Doctor & Strict Charter:**
  - Compliant students who stayed `Eating` and still missed food (`food_shortage` / `late_arrival_valid`) can request backup food or verified `missed_meal_compensation` credit (blocked for opted-out or already-checked-in meals, max one compensation per `(student, meal)`).
  - Unwell students can request light sick-care diet (khichdi, dal soup, toast, fruit, ORS, warm milk) and **infirmary / first-aid referral** (with a one-tap **Report Suspected Food Poisoning (Urgent Referral)** shortcut that triggers an urgent alert).
  - **Emergency Doctor & Food-Related Care Guide (`GET /api/welfare/medical-guide`):** Manager-editable **Campus Emergency Doctor** name/phone/email and infirmary location (`escalation_settings`, zero fake defaults), verified 24×7 India/Odisha helplines (`108` Ambulance, `112` Emergency, `104` Odisha Health Helpline), food-poisoning red-flag signs, and non-prescription supportive-care cards (ORS/hydration, acidity, mild cramps, nausea, food allergy warning) with clear medical disclaimers.
  - Displays Charter rules `PW-01`–`PW-04` and manager **Skip-Reason Insights**.

- **Design System, Motion & Color Discipline:**
  - *Fresh Emerald & Warm Stone* palette (`platewise_design_system.md`) with calm neutral stone meal-type badges (`BREAKFAST`, `LUNCH`, `EVENING SNACKS`, `DINNER`), single-line Poll card headers (with dynamic live/closed subtitles and distinct `Your vote` vs `Leading` pills), neutral stone dish price pills, airy spacing (`py-8`, `space-y-6`, `p-5`/`p-6`), and concise 1-line micro-copy (≤ 10–12 words).
  - **Hover-Only Semantic Action Colors:** Secondary action buttons (**Sign out**, Cancel, Decline, Follow Up, Escalate, Transfer, My Meal QR, `Start Camera`, `Scan Photo`, etc.) stay calm neutral stone at rest and reveal rose / emerald / amber / blue strictly on hover according to their action, keeping solid emerald focused on primary form submit CTAs and active state pills.
  - **GPU-Only Micro-Interactions:** Snappy `cubic-bezier(0.22, 1, 0.36, 1)` curves, tactile `.pw-press` feedback, sliding segmented pill indicators, CSS grid-row accordions (`Collapsible`), animated modal/popover/toast presence, pulsing skeleton loaders (`Skeletons`), scan outcome feedback, value-change pulse rings, and global `@media (prefers-reduced-motion: reduce)` support.

---

## Architecture Overview

```mermaid
flowchart LR
    U["Browser / Mobile (HTTPS)"] --> V["Vercel Services (Beta) · platewisemess.vercel.app"]
    V -->|"/ (SPA fallback)"| UI["React + Vite + Tailwind CSS v4 (frontend/)"]
    V -->|"/api/* & /health (sin1)"| API["FastAPI App (backend/app/)"]
    API --> SVC["Services: ledger · checkin · forecast · polls · canteen · pdf_reports · complaints · welfare"]
    SVC --> DB[("Neon Postgres (sin1, psycopg v3) / SQLite WAL (local)")]
    UI -.->|External Escalation| FSCW["FS&CW Odisha Portal (food.odisha.gov.in)"]
```

---

## Repo Structure

```text
platewise/
├── README.md
├── LICENSE                            # MIT License
├── PLATEWISE.md                       # Initial product & schema blueprint
├── platewise_design_system.md         # Fresh Emerald & Warm Stone design tokens
├── vercel.json                        # Vercel Services config (frontend + backend, sin1)
├── .gitignore
├── backend/
│   ├── app/
│   │   ├── main.py                    # FastAPI app, CORS, router mounts (serverless-safe lifespan)
│   │   ├── database.py                # psycopg v3 URL normalization, PgBouncer pool, UTCDateTime, SQLite WAL
│   │   ├── models.py                  # 30 SQLAlchemy ORM tables + immutability guards
│   │   ├── schedules.py               # Canonical IST hostel meal & poll windows
│   │   ├── schemas.py                 # Pydantic v2 schemas & paise formatting helpers
│   │   ├── auth.py                    # bcrypt hashing, typed JWTs, role guards
│   │   ├── services/
│   │   │   ├── ledger.py              # ACID opt-out, skip reasons, guest passes
│   │   │   ├── confirmations.py       # Today live headcounts, nudges, quick mark
│   │   │   ├── checkin.py             # QR verification, duplicate guard, walk-in penalty
│   │   │   ├── forecast.py            # Batched 6-query WMA demand predictor & no-show buffer
│   │   │   ├── notifications.py       # Atomic single-user & role broadcast helpers
│   │   │   ├── polls.py               # Daily polls, voting, tie-break & winner sync
│   │   │   ├── special_requests.py    # Approval, wallet payment, prepare/refund flow
│   │   │   ├── complaints.py          # Student-owned resolution, 7-day SLA, escalation logs
│   │   │   ├── canteen.py             # Day Scholar QR Pass, top-ups, revocable share codes
│   │   │   ├── pdf_reports.py         # Pure-Python PDF 1.4 A4 report exporter
│   │   │   ├── topups.py              # Manager-verified wallet top-up requests
│   │   │   ├── rescue.py              # Meal transfers, surplus alerts, no-show stats
│   │   │   └── welfare.py             # Strict charter, care requests & compensation
│   │   └── routers/
│   │       ├── auth.py
│   │       ├── canteen.py             # Manager user provisioning & Day Scholar Canteen Pass
│   │       ├── student.py
│   │       ├── manager.py
│   │       ├── community.py           # Notifications, polls, special requests
│   │       ├── complaints.py          # Complaints & escalation contacts
│   │       ├── topups.py              # Student top-ups & manager verification
│   │       ├── rescue.py              # Meal transfers, surplus alerts, no-show nudge
│   │       └── welfare.py             # Charter, care requests & welfare summary
│   ├── seed.py                        # Idempotent realistic hostel seed data
│   ├── tests/
│   │   └── test_platewise.py          # Core + institutional suites (45 pytest tests total)
│   ├── pytest.ini
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── api.js
    │   ├── format.js
    │   ├── context/
    │   │   ├── AuthContext.jsx
    │   │   └── ToastContext.jsx
    │   ├── hooks/
    │   │   ├── useAnimatedPresence.js
    │   │   └── useValueChangeFlash.js
    │   ├── components/
    │   │   ├── Navbar.jsx
    │   │   ├── MobileBottomNav.jsx
    │   │   ├── NotificationBell.jsx
    │   │   ├── GlassControls.jsx
    │   │   ├── Collapsible.jsx
    │   │   ├── ModalShell.jsx
    │   │   ├── Skeletons.jsx
    │   │   ├── PasswordInput.jsx
    │   │   ├── AccountModal.jsx
    │   │   ├── MealCard.jsx
    │   │   ├── MealQrModal.jsx
│   │   │   ├── TransferMealModal.jsx
    │   │   ├── GuestPassModal.jsx
    │   │   ├── AddBalanceModal.jsx
    │   │   ├── ManagerTopupsSection.jsx
    │   │   ├── SpecialRequestCard.jsx
    │   │   ├── EscalationContactsPanel.jsx
    │   │   ├── ComplaintCard.jsx
    │   │   ├── ExportPdfModal.jsx
    │   │   ├── EmergencyDoctorGuide.jsx
    │   │   ├── WelfareCareSection.jsx
    │   │   ├── StrictCharterSection.jsx
    │   │   └── StatusPill.jsx
    │   ├── pages/
    │   │   ├── LoginPage.jsx
    │   │   ├── StudentDashboard.jsx
    │   │   ├── StudentMyQrView.jsx
    │   │   ├── WalletPage.jsx
    │   │   ├── ManagerPrepBoard.jsx
    │   │   ├── ManagerUsersPage.jsx
    │   │   ├── DayScholarDashboard.jsx
    │   │   ├── CounterScanner.jsx
    │   │   ├── AnalyticsPage.jsx
    │   │   ├── MenuManagerPage.jsx
    │   │   ├── PollsPage.jsx
    │   │   ├── SpecialRequestsPage.jsx
    │   │   └── ComplaintsPage.jsx
    │   ├── App.jsx
    │   ├── main.jsx
    │   └── index.css
    ├── index.html
    ├── package.json
    ├── package-lock.json
    └── vite.config.js
```

---

## REST API Summary

| Group | Endpoints |
| :--- | :--- |
| **Auth & Provisioning** | `POST /api/auth/login`, `GET/PATCH /api/auth/me`, `POST /api/auth/change-password`, `GET/POST /api/manager/users` (`POST /api/auth/register` disabled `403`) |
| **Day Scholar Canteen Pass** | `GET /api/canteen/pass`, `POST /api/canteen/topup`, `POST /api/canteen/freeze`, `POST /api/canteen/rotate-qr`, `POST /api/canteen/shares`, `POST /api/canteen/shares/{id}/revoke`, `GET /api/canteen/transactions`, `POST /api/manager/canteen/redeem`, `GET /api/manager/canteen/ledger` |
| **Meals & Wallet** | `GET /api/meals/upcoming`, `POST /api/meals/{id}/preference`, `GET /api/wallet`, `GET /api/guest-passes`, `POST /api/guest-passes`, `POST /api/guest-passes/{id}/cancel` |
| **Wallet Top-Ups** | `GET/POST /api/wallet/topups`, `POST /api/wallet/topups/{id}/cancel`, `POST /api/manager/wallet/topups/{id}/review` |
| **Manager Kitchen & PDF** | `GET/POST /api/manager/meals`, `PATCH /api/manager/meals/{id}`, `GET /api/manager/today-prep`, `GET /api/manager/meals/{id}/unresponsive`, `POST /api/manager/meals/{id}/nudge`, `POST /api/manager/meals/{id}/mark-response`, `GET /api/manager/prep-summary`, `POST /api/manager/checkin/verify`, `POST /api/manager/checkin/emergency-walkin`, `GET /api/manager/forecast`, `POST /api/manager/waste`, `GET /api/manager/analytics`, `GET /api/manager/reports/export-pdf` |
| **Polls & Schedules** | `GET /api/time`, `GET /api/schedules/standard`, `GET /api/polls?scope=today\|all`, `POST /api/manager/polls`, `POST /api/polls/{id}/vote`, `POST /api/manager/polls/{id}/close` |
| **Special Requests** | `GET/POST /api/special-requests`, `POST /api/special-requests/{id}/cancel`, `POST /api/special-requests/{id}/pay`, `POST /api/manager/special-requests/{id}/decision`, `POST /api/manager/special-requests/{id}/fulfill` |
| **Notifications** | `GET /api/notifications`, `POST /api/notifications/{id}/read`, `POST /api/notifications/read-all` |
| **Complaints & SLA** | `GET /api/complaints/contacts`, `PATCH /api/manager/complaints/contacts`, `GET/POST /api/complaints`, `POST /api/manager/complaints/{id}/respond` (`in_review`/`action_taken`), `POST /api/complaints/{id}/resolve` (student only), `POST /api/complaints/{id}/escalate` |
| **Care & Charter** | `GET /api/welfare/charter`, `GET /api/welfare/medical-guide`, `GET/POST /api/care-requests`, `POST /api/manager/care-requests/{id}/resolve`, `GET /api/manager/welfare/summary` |
| **No-Show Rescue** | `GET/POST /api/transfers`, `POST /api/transfers/{id}/cancel`, `GET /api/student/no-show-stats`, `GET/POST /api/manager/surplus-alerts`, `PATCH /api/manager/surplus-alerts/{id}` |
| **Health** | `GET /health` |

Interactive Swagger UI is available at `http://127.0.0.1:8000/docs` when running the backend.

---

## Local Setup

### 1. Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python seed.py
uvicorn app.main:app --reload --port 8000
```

> **SQLite Schema Note:** If upgrading an older local `platewise.db`, delete `backend/platewise.db` (plus `-wal`/`-shm` sidecars) and re-run `python seed.py` so updated SQLite `CHECK` constraints (`credit_ledger.tx_type` and `meal_preferences.skip_reason`) and new tables are created cleanly.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173/` (Vite proxies `/api` requests to `http://127.0.0.1:8000`).

### Environment Variables

| Variable | Purpose | Default (Local Dev) |
| :--- | :--- | :--- |
| `DATABASE_URL` | PostgreSQL or SQLite URL | `sqlite:///./platewise.db` |
| `PLATEWISE_SECRET_KEY` | JWT & meal QR signing secret (set in prod so sessions persist across restarts) | Random per-process key |
| `ALLOW_MANAGER_REGISTRATION` | Set to `false` in prod to disable self-registered manager accounts | `true` (dev/test) |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | `http://localhost:5173,http://127.0.0.1:5173` |
| `CHIEF_WARDEN_NAME` | Default Level 1 escalation contact name | `College Chief Warden` |
| `CHIEF_WARDEN_PHONE` | Optional Chief Warden phone number | Unconfigured (`null`) |
| `CHIEF_WARDEN_EMAIL` | Optional Chief Warden email address | Unconfigured (`null`) |
| `CAMPUS_DOCTOR_NAME` | Default Campus Emergency Doctor name | `Campus Emergency Doctor` |
| `CAMPUS_DOCTOR_PHONE` | Optional Campus Doctor phone number | Unconfigured (`null`) |
| `CAMPUS_DOCTOR_EMAIL` | Optional Campus Doctor email address | Unconfigured (`null`) |
| `INFIRMARY_LOCATION` | Optional campus infirmary location | Unconfigured (`null`) |

---

## Verification

```bash
# Backend pytest suite (33 tests: cutoff, idempotency, reversal, concurrency,
# guest passes, QR verification, WMA forecast, polls, special requests,
# complaints escalation, care requests, skip reasons, medical guide, top-ups,
# account management, optional diet_preference, 4/7-day meal windows, IST schedules,
# meal transfers, surplus alerts, smart no-show buffer, gentle no-show nudge,
# poll auto-approval, real-time /api/time sync, today live headcounts & nudges,
# SDE-4 RBAC/IDOR/QR-forgery/DB-index/UTC audit proofs, manager-only
# provisioning, Day Scholar Canteen QR Pass & shared-pass guards, student-only
# complaint resolution, 7-day SLA auto-escalation, and PDF report export)
pytest backend/tests/test_platewise.py

# Backend lint check (ignoring FastAPI's standard B008 Depends() pattern)
ruff check --ignore B008 backend/app backend/seed.py backend/tests

# Frontend production build
npm run build --prefix frontend
```

Latest verified results:
- `pytest`: **`33 passed, 1 warning`** (upstream Starlette `httpx`/`httpx2` deprecation warning in `TestClient`)
- `vite build`: **`dist/` built cleanly with 0 errors** (`dist/assets/index-E3YpByW_.css 69.75 kB`, `dist/assets/index-BCeF7plO.js 1,314.38 kB`)
- Live production verification on **`https://platewisemess.vercel.app`**: `0` console errors, `0` HTTP `>= 400` responses, `forecast?days=7` ~`306ms` (`sin1` co-located with Neon Postgres), desktop (`1280×800`) and mobile (`390×844`) verified across all roles

---

## Live Production Deployment

PlateWise is deployed live as a single unified project using **Vercel Services** *(in Beta on all plans)* via [`vercel.json`](./vercel.json):

- **Live URL:** [https://platewisemess.vercel.app](https://platewisemess.vercel.app)
- **Services & Routing:**
  - `backend` (`root: "backend"`, `entrypoint: "app.main:app"`, region **`sin1`**) serves `/api/(.*)` and `/health`.
  - `frontend` (`root: "frontend"`, Vite build `dist/`) serves `/(.*)` with SPA fallback to `/index.html`.
- **Database:** **Neon Postgres** (`sin1`, free plan) connected via pooled `DATABASE_URL`. [`backend/app/database.py`](./backend/app/database.py) normalizes `postgres://` / `postgresql://` URLs to `postgresql+psycopg://`, passes `prepare_threshold=None` for PgBouncer transaction pooling, and applies conservative serverless pool limits (`pool_size=3, max_overflow=2`) when `VERCEL` is set.
- **Production Environment Variables:** `DATABASE_URL` (connected from Neon), `PLATEWISE_SECRET_KEY` (Secret — persistent across cold starts), and `ALLOW_MANAGER_REGISTRATION=false`.
- **Database Seeding:** Run `python backend/seed.py` once with `DATABASE_URL` (and optionally `PLATEWISE_ADMIN_EMAIL` / `PLATEWISE_ADMIN_PASSWORD`) pointing to your Neon Postgres instance (idempotent — safe to re-run).

---

## Contributing

Contributions, bug reports, and feature suggestions are welcome:

1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Keep backend tests passing (`pytest backend/tests/test_platewise.py`), linting clean (`ruff check --ignore B008 backend/app backend/seed.py backend/tests`), and the frontend building cleanly (`npm run build --prefix frontend`).
3. Open a Pull Request describing the change and test coverage.

---

## Disclaimer

The **Basic Food-Related Care & Emergency Doctor Guide** included in PlateWise is strictly for general supportive care and first-aid awareness (such as hydration/ORS guidance and emergency helpline numbers). It is **not** medical advice, diagnosis, or a prescription. For emergencies in Odisha / India, dial **108** immediately or consult a qualified doctor.

---

## License

This project is licensed under the **MIT License** — Copyright © 2026 Asutosh Sahu.

You are free to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of this software under the terms of the full license text in [`LICENSE`](./LICENSE). The software is provided "as is", without warranty of any kind.

---

## Offline Hybrid RAG Docs Tool & Eval Scorecard

<!-- RAG_SCORECARD_START -->
Indexed **9 real repository docs** (**182 chunks**, `1024`-d hashed TF-IDF + char 4-gram vector space, zero external API calls) evaluated on **40 curated queries** (30 answerable, 10 out-of-scope):

| Mode | Hit@1 | Hit@3 | Hit@5 | MRR@5 | Citation Grounding | Abstention | False Abstain | p50 (ms) | p95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| BM25 only | 76.7% | 90.0% | 90.0% | 0.828 | 100.0% | 100.0% | 0.0% | 0.98 | 2.08 |
| 1024-d Vector only | 53.3% | 70.0% | 73.3% | 0.618 | 100.0% | 100.0% | 13.3% | 0.85 | 1.75 |
| **Hybrid (RRF)** | 76.7% | 90.0% | 96.7% | 0.837 | 100.0% | 100.0% | 0.0% | 0.95 | 1.80 |

Reproduce locally:
```bash
python scripts/rag_docs.py "What is the dinner opt-out cutoff time?"
python scripts/eval_rag.py
```
<!-- RAG_SCORECARD_END -->
