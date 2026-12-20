# PlateWise

Hostel/PG Meal Opt-Out Ledger, Cutoff Enforcement, Counter QR Verification & Kitchen Demand Forecaster.

Built with **FastAPI + SQLAlchemy + PostgreSQL/SQLite** on the backend and **React (Vite) + Tailwind CSS** following the *Fresh Emerald & Warm Stone* design system in [`platewise_design_system.md`](./platewise_design_system.md).

## Key Features

- **Strict UTC Cutoff Enforcement:** Students toggle `Eating` ↔ `Skipping` before `cutoff_at`. The backend strictly enforces `UTC_NOW < meal.cutoff_at` (`403 Forbidden` at or after cutoff, including exact equality) and blocks preference changes after check-in.
- **Immutable Integer-Paise Credit Ledger:** Append-only `credit_ledger` table (`+4500`, `-4500`, `-6000`, etc.) with balance computed as `SUM(delta_paise)`. Enforces idempotency (no double-credits), exact net-credit reversals, non-negative wallet balance guard, and ORM update/delete protection.
- **Concurrency Safety:** Uses `SELECT ... FOR UPDATE` on PostgreSQL and `BEGIN IMMEDIATE` + WAL mode on SQLite to serialize read-modify-write wallet and check-in operations.
- **Guest Meal Passes:** Issue single-use guest passes with scannable QR codes and cancel/refund before cutoff.
- **Counter QR Scanner (Anti-Ghosting):** Browser webcam scanner (`html5-qrcode`) plus manual fallback with three icon-paired high-contrast banners: `VERIFIED` (green), `OPTED_OUT_BLOCK` (red + emergency walk-in debit option), and `DUPLICATE_SCAN` (amber).
- **Kitchen Prep Board & WMA Forecaster:** Live locked headcounts (`Plates to Cook = Eating + Active Guest Passes`), 4-week Weighted Moving Average demand forecast (`0.40, 0.30, 0.20, 0.10`) with `exam_week`/`holiday` factors and `85%` cold-start fallback, plus post-meal waste tracking.
- **1-Click Recruiter Demo Mode:** Instant `Try Demo Student` and `Try Demo Manager` buttons right on the sign-in screen.

## Repo Structure

```text
platewise/
├── PLATEWISE.md                 # Product & API blueprint
├── platewise_design_system.md   # UI/UX design system (Fresh Emerald & Warm Stone)
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app, CORS, router mounts
│   │   ├── database.py          # Engine/session factory & UTCDateTime decorator
│   │   ├── models.py            # 7 SQLAlchemy ORM tables + immutability guards
│   │   ├── schemas.py           # Pydantic v2 schemas & integer-paise formatting
│   │   ├── auth.py              # bcrypt hashing, typed JWTs, demo provisioning
│   │   ├── services/
│   │   │   ├── ledger.py        # ACID opt-out, reversal, guest pass transactions
│   │   │   ├── checkin.py       # QR verification, duplicate guard, emergency walk-in
│   │   │   └── forecast.py      # WMA demand predictor with cold-start safety
│   │   └── routers/
│   │       ├── auth.py
│   │       ├── student.py
│   │       └── manager.py
│   ├── seed.py                  # Seeds 2 demo users, 20 students, 14 days history
│   ├── tests/
│   │   └── test_platewise.py    # Edge-case, boundary, and concurrency test suite
│   ├── pytest.ini
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── api.js
    │   ├── format.js
    │   ├── context/AuthContext.jsx
    │   ├── components/          # Navbar, MobileBottomNav, MealCard, Modals, Pills
    │   ├── pages/               # Login, StudentDashboard, Wallet, MyQR, Manager views
    │   ├── App.jsx
    │   ├── main.jsx
    │   └── index.css
    ├── index.html
    ├── package.json
    └── vite.config.js
```

## Quick Start (Local)

### 1. Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python seed.py
uvicorn app.main:app --reload --port 8000
```

Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`

Environment variables (optional for local dev, recommended in production):
- `DATABASE_URL` — PostgreSQL connection string (defaults to `sqlite:///./platewise.db`)
- `PLATEWISE_SECRET_KEY` — signing secret for auth and meal QR JWTs
- `CORS_ORIGINS` — comma-separated allowed origins (defaults to `http://localhost:5173,http://127.0.0.1:5173`)

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` (Vite proxies `/api` to `http://127.0.0.1:8000`).

## Running Tests & Build

```bash
# Backend tests (from repo root)
pytest backend/tests/test_platewise.py

# Frontend production build
cd frontend
npm run build
```

## Test Coverage Highlights

- Cutoff success (`-10 min`), cutoff rejection (`+1s`), exact boundary (`== cutoff_at` vs `-1µs`), and IST (`+05:30`) → UTC normalization
- Idempotency (no double-credit on rapid/repeat skip requests)
- Exact net-credit reversal (even after `meal.credit_value_paise` changes) and non-negative wallet guard
- Immutable append-only `credit_ledger` enforcement and post-check-in preference guard
- Multi-threaded race tests for concurrent double-skip, double-spend, and double-scan
- Counter QR verification (`VERIFIED`, `OPTED_OUT_BLOCK`, `DUPLICATE_SCAN`), typed JWT rejection, guest pass lifecycle, emergency walk-in
- WMA forecaster 4-week math, partial window renormalization, holiday/exam adjustments, and `85%` cold-start baseline
- Idempotent seed script and manager menu listing/editing endpoints
