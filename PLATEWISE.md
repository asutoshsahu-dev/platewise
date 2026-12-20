# PlateWise — Complete Build & Feature Blueprint

> **Goal:** Build a production-grade, interview-ready Hostel/PG Meal Opt-Out Ledger & Kitchen Demand Forecaster for **₹0** hosting cost, with clear architecture you can explain line-by-line in interviews.

---

## 1. Project Overview

### The Real-Life Problem
* Hostels and PGs waste kilograms of cooked food daily because students eat out or go home without informing the mess.
* Mess cooks prepare food by rough guesswork instead of real headcount.
* Students pay fixed monthly mess fees even when they skip 10–15 meals a month.

### The PlateWise Solution
* **Students** toggle `Eating` / `Skipping` for upcoming meals before a strict cutoff timer.
* Valid opt-outs earn **Meal Rebate Credits** stored in an immutable bank-style **Credit Ledger**, which can be saved or redeemed for **Guest Meal Passes**.
* At the mess counter, a **QR Check-In Scanner** blocks "ghost opt-outs" (opting out for credit, then sneaking in to eat) and duplicate plates.
* **Mess Managers** see exact locked headcounts before cooking starts, log post-meal waste, and get a **Weighted Moving Average Demand Forecast** for upcoming days.

---

## 2. Tech Stack (100% Free & Best for AI-Assisted Coding)

### Best Recommended Stack (Fastest + Easiest to Explain)

| Layer | Technology | Why Choose This? |
| :--- | :--- | :--- |
| **Frontend** | **React (Vite) + Tailwind CSS** *(or plain HTML/Tailwind/JS)* | Clean component UI, works on mobile & desktop browsers |
| **Backend** | **Python + FastAPI** | Reads like plain English; auto-generates `/docs` Swagger UI for instant API testing without Postman |
| **Database** | **PostgreSQL** | Ideal for showing SQL `JOIN`s, `UNIQUE` constraints, and `ACID` wallet transactions in interviews |
| **QR Generation & Scan** | `qrcode` (Python/JS) + `html5-qrcode` (Browser JS) | Zero-cost webcam/phone camera QR scanning inside the browser |
| **Charts** | `Chart.js` or `Recharts` | Clean waste-reduction & demand-forecast graphs |

*(Alternative JS Stack: React + Tailwind CSS + **Node.js (Express)** + PostgreSQL.)*

### ₹0 Cloud Deployment Setup

| Component | Free Host | Important Tip |
| :--- | :--- | :--- |
| **Frontend** | **Vercel** or **Netlify** | Auto-deploys on every `git push` |
| **Backend** | **Render** (Free Web Service) | Supports FastAPI / Express out of the box |
| **Database** | **Neon** or **Supabase** (Free PostgreSQL) | **Do not** use local SQLite on Render free tier—Render resets local files when free instances sleep |

---

## 3. Complete Feature Specification

### Module A: Authentication & 1-Click Recruiter Demo Mode
1. **Standard Auth:** Email + password login (`bcrypt` hashed passwords + JWT token), storing `name`, `role` (`student` | `manager`), and `room_no` / `hostel_block`.
2. **1-Click Demo Login (Portfolio Booster):**
   * Buttons right on the login page: **`Try Demo Student`** and **`Try Demo Mess Manager`**.
   * Lets HR/interviewers test every student & kitchen flow in 5 seconds without creating an account.

---

### Module B: Weekly Menu & Meal Schedule
3. **Meal Cards (Today & Next 3 Days):**
   * Slots: `Breakfast`, `Lunch`, `Snacks`, `Dinner`.
   * Displays menu items, serving window (`start_at` – `end_at`), cutoff time (`cutoff_at`), credit value (e.g., `₹45`), and special calendar flags (`normal`, `exam_week`, `holiday`).
4. **Manager Menu & Bulk Schedule Creator:**
   * Mess manager can add/edit meals, set custom credit values per meal type, and toggle `exam_week` / `holiday` tags that feed into the forecaster.

---

### Module C: Strict Cutoff-Locked Opt-Out / Opt-In
5. **1-Tap Meal Toggle (`Eating` ↔ `Skipping`):**
   * Live countdown per meal: e.g., `"Locks in 01h 24m 10s"`.
   * By default, registered students count as `eating` (or opted-in).
   * Switching `eating -> skipped` **before `cutoff_at`** immediately credits the student's ledger.
   * Switching `skipped -> eating` **before `cutoff_at`** reverses (debits) that credit back cleanly.
6. **Backend Cutoff Enforcement & Idempotency:**
   * UI disables the toggle after `cutoff_at`, **and** the backend strictly checks `UTC_NOW < meal.cutoff_at` (returning `403 Forbidden` if expired).
   * Clicking `Skip` twice rapidly must **not** grant double credit (handled inside one database transaction checking the previous state).

---

### Module D: Immutable Meal Credit Ledger (Wallet)
7. **Bank-Style Append-Only Ledger:**
   * Never store only a mutable `balance = 120` column! Store every change as an immutable transaction row in `credit_ledger` (`+4500 paise` opt-out, `-4500 paise` opt-back-in, `-6000 paise` guest pass).
   * Store all money in **integer paise** (`4500` = ₹45.00) to prevent floating-point rounding bugs (`0.1 + 0.2 !== 0.3`).
   * Current balance = `SUM(delta_paise)` for the user (validated inside a DB transaction so balance can never drop below `0`).
8. **Wallet Statement Page:**
   * Shows current credit balance (₹), total skipped meals this month, and itemized credit/debit history with timestamps.

---

### Module E: Guest Meal Pass System
9. **Generate Guest Pass:**
   * Student spends earned credits (e.g., ₹60 for Lunch/Dinner) to issue a single-use guest pass for an upcoming meal (`guest_name`, `meal_id`, unique `pass_code`).
   * Generates a scannable QR code on screen that the student can screenshot/share with their visiting friend.
10. **Cancel & Refund Before Cutoff:**
    * If the friend cancels *before* `cutoff_at`, the student can cancel the `active` guest pass and receive an automatic ledger refund.

---

### Module F: Digital Meal Token & Counter QR Check-In (Anti-Ghosting)
11. **Student Meal QR Code:**
    * During the meal serving window, the student opens **"My Meal QR"**, which renders a signed or unique token encoding `(user_id, meal_id, meal_token)`.
12. **Manager Counter QR Scanner:**
    * Opens webcam/phone camera via `html5-qrcode` (plus manual code fallback for testing without a camera).
    * Instant visual & sound feedback with 3 outcomes:
      * **GREEN (`VERIFIED`):** Student is `eating` (or Guest Pass is `active`) -> marks check-in timestamp / marks guest pass `used`.
      * **RED (`OPTED_OUT_BLOCK`):** Student skipped this meal for credit -> blocks entry (*"Opted out at 10:15 AM — cannot check in"*). Optional manager button: **"Allow Emergency Walk-In (Deduct Credit)"**.
      * **YELLOW (`DUPLICATE_SCAN`):** Already checked in for this meal at `1:12 PM` -> blocks second plate.

---

### Module G: Live Kitchen Prep Dashboard
13. **Exact Locked Headcount Board:**
    * Shows per-meal real-time totals:
      * `Total Students`
      * `Confirmed Eating`
      * `Confirmed Skipped`
      * `Active Guest Passes`
      * **`Total Plates to Cook = Confirmed Eating + Active Guest Passes`**
    * During meal hours, displays **Live Check-Ins (`94 / 142 plates served`)** so cooks see turnout pace.

---

### Module H: Smart Kitchen Demand Forecaster
14. **Weighted Moving Average (WMA) Turnout Predictor:**
    * Predicts expected turnout percentage for an upcoming meal using the last 4 matching `(weekday, meal_type)` sessions (e.g., last 4 Friday Dinners):
      * Recent weeks get higher weight: `(0.40 * W-1) + (0.30 * W-2) + (0.20 * W-3) + (0.10 * W-4)`
    * Applies adjustment factors for special calendar flags (e.g., `holiday` reduces expected turnout; `exam_week` keeps turnout near baseline).
    * **Cold-Start Fallback:** If fewer than 4 past weeks exist (brand new deployment), falls back cleanly to available average or `85%` default baseline.
    * Displays: `Predicted Turnout %`, `Estimated Plates`, and `Difference vs. Full Hostel Capacity` so managers buy groceries smarter days ahead.

---

### Module I: Post-Meal Waste & Impact Analytics
15. **Waste Logger Form:**
    * After serving ends, the manager enters `cooked_kg` and `leftover_kg` (plus optional reason note like `"Rainy evening"` or `"Unpopular dish"`).
16. **Impact Charts & Insights:**
    * **Food Waste Trend Chart:** Tracks `leftover_kg / cooked_kg` (%) across days.
    * **Impact KPIs:** Total Food Waste Prevented (kg estimate from skipped meals), Total Student Rebates Saved (₹), and **Top Most-Skipped Meals** (alerts kitchen which menu items students skip most!).

---

## 4. Database Schema (PostgreSQL — 7 Clean Tables)

```sql
-- 1. Users (Students & Mess Managers)
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('student', 'manager')),
    hostel_block VARCHAR(30),
    room_no VARCHAR(20),
    is_demo BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Meals (Daily Schedule & Menu)
CREATE TABLE meals (
    id SERIAL PRIMARY KEY,
    meal_date DATE NOT NULL,
    meal_type VARCHAR(20) NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'snacks', 'dinner')),
    menu_items TEXT NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    cutoff_at TIMESTAMPTZ NOT NULL,
    credit_value_paise INTEGER NOT NULL CHECK (credit_value_paise > 0),
    guest_price_paise INTEGER NOT NULL CHECK (guest_price_paise > 0),
    day_tag VARCHAR(20) DEFAULT 'normal' CHECK (day_tag IN ('normal', 'exam_week', 'holiday')),
    UNIQUE (meal_date, meal_type)
);

-- 3. Meal Preferences (Opt-In / Opt-Out State)
CREATE TABLE meal_preferences (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    meal_id INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL CHECK (status IN ('eating', 'skipped')),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (user_id, meal_id)
);

-- 4. Credit Ledger (Immutable Wallet Transactions)
CREATE TABLE credit_ledger (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    meal_id INTEGER REFERENCES meals(id) ON DELETE SET NULL,
    delta_paise INTEGER NOT NULL,
    tx_type VARCHAR(30) NOT NULL CHECK (
        tx_type IN ('opt_out_credit', 'opt_in_reversal', 'guest_pass_debit', 'guest_pass_refund', 'walkin_penalty')
    ),
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Guest Passes
CREATE TABLE guest_passes (
    id SERIAL PRIMARY KEY,
    host_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    meal_id INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    guest_name VARCHAR(100) NOT NULL,
    pass_code VARCHAR(64) UNIQUE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'used', 'cancelled')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    used_at TIMESTAMPTZ
);

-- 6. Meal Check-Ins (Counter QR Verification)
CREATE TABLE meal_checkins (
    id SERIAL PRIMARY KEY,
    meal_id INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    guest_pass_id INTEGER REFERENCES guest_passes(id) ON DELETE CASCADE,
    checkin_type VARCHAR(20) NOT NULL CHECK (checkin_type IN ('student', 'guest', 'emergency_walkin')),
    checked_in_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (meal_id, user_id),
    UNIQUE (guest_pass_id)
);

-- 7. Waste Logs (Kitchen Analytics)
CREATE TABLE waste_logs (
    id SERIAL PRIMARY KEY,
    meal_id INTEGER UNIQUE NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    cooked_kg NUMERIC(6,2) NOT NULL CHECK (cooked_kg >= 0),
    leftover_kg NUMERIC(6,2) NOT NULL CHECK (leftover_kg >= 0),
    notes TEXT,
    logged_by INTEGER REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## 5. REST API Contract

### Auth & Demo
* `POST /api/auth/register` — Create student/manager account
* `POST /api/auth/login` — Email/password login -> returns JWT
* `POST /api/auth/demo` — `{ "role": "student" | "manager" }` -> instant JWT for demo account

### Student Flows
* `GET /api/meals/upcoming` — List upcoming meals + current student's `eating`/`skipped` status + countdown seconds + student's signed meal QR token
* `POST /api/meals/{meal_id}/preference` — `{ "status": "skipped" | "eating" }` -> checks `cutoff_at` and updates preference + `credit_ledger` atomically
* `GET /api/wallet` — Returns current integer balance + formatted ₹ + full `credit_ledger` history
* `POST /api/guest-passes` — `{ "meal_id": 5, "guest_name": "Rohan" }` -> atomically verifies `balance >= guest_price_paise`, debits ledger, creates pass QR
* `POST /api/guest-passes/{id}/cancel` — Cancels `active` pass before cutoff and refunds ledger

### Manager / Kitchen Flows
* `POST /api/manager/meals` — Create meal (or seed 7-day menu)
* `GET /api/manager/prep-summary?meal_id={id}` — Returns `total_students`, `eating_count`, `skipped_count`, `guest_passes_count`, `plates_to_cook`, `checked_in_count`
* `POST /api/manager/checkin/verify` — `{ "meal_id": 5, "qr_payload": "..." }` -> validates student or guest QR and records check-in
* `POST /api/manager/checkin/emergency-walkin` — Allows opted-out student to eat by writing `walkin_penalty` debit to `credit_ledger`
* `GET /api/manager/forecast?days=7` — Runs Weighted Moving Average turnout prediction for the next 7 days
* `POST /api/manager/waste` — Log `cooked_kg` and `leftover_kg` for a completed meal
* `GET /api/manager/analytics` — Returns waste trend series, total rebates earned, total kg saved, and top skipped dishes

---

## 6. UI Screens Checklist

### Student View
1. **Login / Demo Landing Screen** — Clean pitch + big **`Demo Student`** & **`Demo Manager`** buttons.
2. **My Meals Tab** — Today & next 3 days meal cards, menu preview, live countdown badge, 1-tap `Eating / Skip` toggle.
3. **My Meal QR Modal** — Large scannable QR token for the active serving meal.
4. **Wallet & Guest Passes Tab** — Total ₹ saved, transaction history table, "Create Guest Pass" form + guest QR card.

### Mess Manager View
5. **Kitchen Prep Board** — Big clear numbers (`Cook for 142 Plates`), live check-in progress bar, and next meal preview.
6. **Counter QR Scanner** — Camera scanner (`html5-qrcode`) + instant Green/Red/Yellow verification banner + emergency walk-in option.
7. **Forecast & Waste Analytics** — Next-7-day predicted turnout chart, waste % chart, top-skipped meals card, and quick leftover-kg logger.
8. **Menu Manager** — Add/edit menu items & `exam_week` / `holiday` tags.

---

## 7. Automated Tests Checklist (Write These for Interviews!)

Create `backend/tests/test_platewise.py` (with `pytest`) to verify every tricky edge case:
1. **Cutoff Success:** Opting out 10 minutes *before* `cutoff_at` succeeds and adds exact `credit_value_paise` to `credit_ledger`.
2. **Cutoff Rejection:** Opting out 1 second *after* `cutoff_at` returns `403` and leaves `credit_ledger` untouched.
3. **Idempotency (Anti-Double-Credit):** Calling `POST /preference {"status": "skipped"}` twice does **not** add credit twice.
4. **Reversal:** Switching `skipped -> eating` before `cutoff_at` inserts an `opt_in_reversal` debit so net balance becomes `0`.
5. **Wallet Non-Negative Guard:** Creating a guest pass when `balance < guest_price_paise` fails with `400 Insufficient Credits`.
6. **Counter Verification Rules:**
   * Opted-out student scan -> rejected (`OPTED_OUT_BLOCK`).
   * Valid student first scan -> accepted (`VERIFIED`).
   * Valid student second scan -> rejected (`DUPLICATE_SCAN`).
7. **Forecaster Cold-Start:** Predicting with 0 historical rows returns the safe default baseline instead of dividing by zero.

---

## 8. Recommended Repo Folder Structure

```text
platewise/
├── README.md                    # Screenshots, ER diagram, live link, test results
├── PLATEWISE_BLUEPRINT.md       # This full build spec
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app + CORS + router mounts
│   │   ├── database.py          # PostgreSQL connection pool
│   │   ├── models.py            # SQLAlchemy models / Pydantic schemas
│   │   ├── auth.py              # JWT & password hashing + demo login
│   │   ├── services/
│   │   │   ├── ledger.py        # ACID opt-out & guest pass transactions
│   │   │   ├── checkin.py       # QR validation & duplicate-scan guard
│   │   │   └── forecast.py      # Weighted Moving Average demand predictor
│   │   └── routers/
│   │       ├── student.py
│   │       └── manager.py
│   ├── seed.py                  # Populates 14 days of realistic hostel history + demo users
│   ├── tests/
│   │   └── test_platewise.py
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── api.js
    │   ├── pages/
    │   │   ├── LoginPage.jsx
    │   │   ├── StudentDashboard.jsx
    │   │   ├── WalletPage.jsx
    │   │   ├── ManagerPrepBoard.jsx
    │   │   ├── CounterScanner.jsx
    │   │   └── AnalyticsPage.jsx
    │   └── App.jsx
    └── package.json
```

---

## 9. Step-by-Step AI Build Prompts (Build 1 Piece at a Time)

> [!IMPORTANT]
> **The 30-Second Ownership Rule:** Never commit AI-written code until you ask the AI to explain the file line-by-line and can explain what it does out loud in 30 seconds without notes.

1. **Prompt 1 (Database & Seed):** *"Using `PLATEWISE_BLUEPRINT.md` Section 4, create `backend/app/database.py`, SQLAlchemy models, and `seed.py` that populates 2 demo users, 20 students, and 14 days of past meal attendance & waste logs."*
2. **Prompt 2 (Auth + Meal Toggle + Ledger Transaction):** *"Implement `/auth/login`, `/auth/demo`, `/meals/upcoming`, and `/meals/{id}/preference` using strict UTC cutoff validation and a single ACID transaction for `credit_ledger`. Explain every line of the transaction."*
3. **Prompt 3 (Guest Passes + QR Check-In):** *"Implement `/guest-passes`, cancel/refund before cutoff, and `/manager/checkin/verify` enforcing `OPTED_OUT_BLOCK` and `DUPLICATE_SCAN`."*
4. **Prompt 4 (Forecaster + Analytics):** *"Implement `forecast.py` using Weighted Moving Average over matching weekdays with holiday/exam adjustment and cold-start safety, plus `/manager/waste` and `/manager/analytics`."*
5. **Prompt 5 (Automated Tests):** *"Write `backend/tests/test_platewise.py` covering all 7 edge cases in Section 7 and verify every test passes."*
6. **Prompt 6 (Frontend UI):** *"Build the React + Tailwind frontend (`frontend/`) with mobile-first cards, live countdowns, `html5-qrcode` counter scanner, `Chart.js` waste/forecast charts, and 1-Click Demo Login buttons."*
7. **Prompt 7 (Deploy & Polish):** *"Deploy PostgreSQL on Neon, FastAPI on Render, React on Vercel, record a 45-second demo GIF, and write a clean `README.md` with ER diagram and test output."*
