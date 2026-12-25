# PlateWise — Complete Project Documentation

> **Document Purpose:** Comprehensive, code-verified technical, functional, and operational specification for external engineering review, institutional Dean evaluation, and future campus rollout planning.  
> **Source of Truth:** Audited directly against the final repository state at commit `800a213` (and subsequent final-release docs commit; `frontend/src/*`, `backend/app/*`, `backend/tests/*`, `scripts/reset_demo.py`, `scripts/seed_realistic_campus.py`, `vercel.json`). No features, integrations, savings figures, or test results are fabricated.  
> **Document Version:** 2.1 (Final Release — December 25, 2026)  
> **Generation Date:** December 25, 2026 (`Asia/Kolkata` IST)  
> **Live Demonstration Deployment:** [https://platewisemess.vercel.app](https://platewisemess.vercel.app)  
> **Security Notice:** This document intentionally omits production secrets, database connection strings, JWT signing keys, API tokens, real student personal data, and literal passwords. Sensitive settings use `<placeholder>` tokens.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Complete Feature Inventory & Exhaustive Checklist](#2-complete-feature-inventory--exhaustive-checklist)
   - [2.1 Exhaustive Feature Checklist](#21-exhaustive-feature-checklist)
   - [2.2 Shared Authentication, Session & Global Shell Features](#22-shared-authentication-session--global-shell-features)
   - [2.3 Hostel Student Features (`student`)](#23-hostel-student-features-student)
   - [2.4 Day Scholar Features (`day_scholar`)](#24-day-scholar-features-day_scholar)
   - [2.5 Mess Manager & Operations Features (`manager`)](#25-mess-manager--operations-features-manager)
   - [2.6 Kitchen Staff Note (Role Consolidation)](#26-kitchen-staff-note-role-consolidation)
   - [2.7 Dean / Principal / Warden Features (`dean`)](#27-dean--principal--warden-features-dean)
3. [System Architecture](#3-system-architecture)
4. [Role-Based Access Control (RBAC)](#4-role-based-access-control-rbac)
5. [Complete User Workflows](#5-complete-user-workflows)
6. [New Feature Documentation (Audit Enhancement Phase — v1.1 / v2.0)](#6-new-feature-documentation-audit-enhancement-phase--v11--v20)
7. [Database Documentation (30 Tables)](#7-database-documentation-30-tables)
8. [API Documentation (105 Endpoints)](#8-api-documentation-105-endpoints)
9. [Dashboards, Analytics & Calculation Reference](#9-dashboards-analytics--calculation-reference)
10. [Security and Privacy](#10-security-and-privacy)
11. [UI/UX, Navigation & Performance Architecture](#11-uiux-navigation--performance-architecture)
12. [External Integrations](#12-external-integrations)
13. [Reports and Exports](#13-reports-and-exports)
14. [Testing and Reliability](#14-testing-and-reliability)
15. [Known Limitations and Future Roadmap](#15-known-limitations-and-future-roadmap)
16. [Final Feature Matrix](#16-final-feature-matrix)
17. [Change History (vs. `PLATEWISE_DEAN_REVIEW.md` v1.0)](#17-change-history-vs-platewise_dean_reviewmd-v10)
18. [Final Project Summary](#18-final-project-summary)

---

## 1. Project Overview

### 1.1 Product Name and Purpose
**PlateWise** is a full-stack **Hostel Mess Management, Food Waste Reduction, and Day Scholar Canteen QR Pass Platform** designed for Indian college campuses (configured with standard Odisha menu presets and `Asia/Kolkata` IST meal schedules).

### 1.2 Problem Statement
Traditional college hostel messes and campus canteens rely on paper registers, rough cooking estimates, delayed verbal complaints, and unverified manual fee adjustments. This leads to:
1. **Preventable food waste and over-cooking** caused by unrecorded absences and no-shows.
2. **Ghost opt-outs and pass misuse**, where students claim refunds or skip verbally yet still eat, or share static QR screenshots.
3. **Opaque wallet/rebate accounting**, causing billing disputes between students, mess contractors, and administration.
4. **Slow grievance redressal and missing oversight**, with no escalation deadlines, no structured student feedback tied to menus, and no non-PII executive dashboards for Deans or Principals.
5. **Untracked surplus food**, leaving excess cooked food unallocated rather than routed to staff, NGOs, or families in need.

### 1.3 Objectives
- Provide server-enforced, time-bound (`IST`) meal opt-out / opt-in workflows with exact integer-paise (`₹0.01`) wallet ledgers.
- Prevent duplicate scans, QR screenshot replay, and post-skip dining entry through atomic database locking.
- Give Day Scholars an isolated prepaid Canteen QR Pass with controlled time-limited, spend-capped sharing.
- Replace manual menu guesswork with Weighted Moving Average (WMA) demand forecasting, dietary headcounts, ingredient stock tracking, and forecast-linked procurement estimates.
- Enforce student-owned grievance resolution with 7-day automatic escalation tracking.
- Give college leadership a read-only, privacy-filtered executive dashboard, interactive impact estimator, and downloadable PDF reports.

### 1.4 Target Users
1. **Hostel Students (`student`)** — Resident students consuming daily hostel mess meals (Breakfast, Lunch, Evening Snacks, Dinner).
2. **Day Scholars (`day_scholar`)** — Non-resident students using the college canteen via prepaid QR passes.
3. **Mess Managers (`manager`)** — Mess/canteen administrators and counter operators (also covering kitchen prep, inventory, hygiene, and QR scanning — no separate `kitchen_staff` role exists in code).
4. **Dean / Principal (`dean`)** — Institutional oversight role with read-only, strictly non-PII executive analytics and Executive Summary PDF exports (no separate `warden` role exists in code; Chief Warden contacts are configurable records inside `escalation_settings`).

### 1.5 Key Benefits
- **Transparent Accounting:** All Hostel Student credits/debits (`credit_ledger`) and Day Scholar canteen transactions (`canteen_transactions`) use integer paise (`100` paise = `₹1.00`) inside append-only tables guarded by ORM `before_update` and `before_delete` hooks.
- **Anti-Waste Loops:** Pre-cutoff opt-outs, post-cutoff meal transfers (`MT-...`), non-punitive no-show nudges, last-minute surplus food alerts (`Donate Food`), and post-meal waste logging work together in one database.
- **Institutional Governance:** Append-only `admin_audit_logs`, check-in-gated anonymous meal ratings (`meal_ratings`), daily 8-point hygiene logs (`hygiene_logs`), allergen guidance tags, and a non-PII `executive_summary` PDF report.
- **Mobile-First Speed:** Responsive React 19 UI with lazy-loaded heavy chunks (`html5-qrcode`, `recharts`, `qrcode.react`), SWR in-memory caching, and continuous camera QR scanning with manual short-code fallbacks.

### 1.6 Technology Stack (Verified from Manifests)

| Layer | Technology / Version Constraint | Source File |
| :--- | :--- | :--- |
| **Frontend Framework** | React `^19.1.0`, React DOM `^19.1.0` (JavaScript ES Modules — no TypeScript) | [frontend/package.json](frontend/package.json) |
| **Build Tool & Dev Server** | Vite `^6.3.5`, `@vitejs/plugin-react` `^4.5.2` | [frontend/package.json](frontend/package.json) |
| **Styling** | Tailwind CSS `^4.1.8` (`@tailwindcss/vite`), custom tokens in `index.css` | [frontend/src/index.css](frontend/src/index.css) |
| **Icons, QR & Charts** | `lucide-react` `^0.511.0`, `qrcode.react` `^4.2.0`, `html5-qrcode` `^2.3.8`, `recharts` `^2.15.3` | [frontend/package.json](frontend/package.json) |
| **Backend Framework** | FastAPI `>=0.115.0`, Uvicorn `>=0.30.0`, Pydantic `>=2.9.0` | [backend/requirements.txt](backend/requirements.txt) |
| **ORM & Database Driver** | SQLAlchemy `>=2.0.30`, `psycopg[binary]>=3.2.0` (PostgreSQL on `python < 3.15`), SQLite (local dev/tests) | [backend/requirements.txt](backend/requirements.txt) |
| **Auth & Security** | `PyJWT>=2.9.0` (HS256), `bcrypt>=4.2.0` | [backend/requirements.txt](backend/requirements.txt) |
| **PDF Generation** | Built-in zero-dependency pure-Python PDF 1.4 writer (`Helvetica` Type1, A4 portrait) | [backend/app/services/pdf_reports.py](backend/app/services/pdf_reports.py) |
| **Testing** | `pytest>=8.0.0`, `httpx>=0.27.0` (`TestClient`) | [backend/requirements.txt](backend/requirements.txt) |
| **Deployment** | Vercel Services (`sin1` region) serving Vite SPA (`frontend/dist`) + FastAPI (`app.main:app`) + Neon PostgreSQL | [vercel.json](vercel.json) |

### 1.7 Current Project Status
- **Status:** Operational **demonstration product and institutional proposal** deployed live on Vercel (`sin1`) + Neon PostgreSQL.
- **Not Yet Commercial Campus Production:** Top-up payments rely on manual UTR verification (no payment gateway webhook), file attachments are filename-only text (no cloud object storage), outbound SMS/WhatsApp/email use client click-to-share links (`sms:`, `tel:`, `mailto:`, `wa.me`), and demo login cards are enabled via `VITE_SHOW_DEMO_LOGIN=true` on the preview deployment.
- **Database State:** Live schema contains **27 ORM tables** (auto-migrated idempotently by `init_db()` in `backend/app/database.py`). On the clean demo deployment, `scripts/reset_demo.py` seeds strictly 3 accounts (`student`, `day_scholar`, `manager`), 28 Odisha Regular Menu slots, 1 `escalation_settings` singleton, and 1 opening `credit_ledger` entry (`₹500.00`). No `dean` demo account is seeded by default; Managers can open `/executive` directly via the sidebar, and `dean` accounts can be created via DB/admin when approved.

---

## 2. Complete Feature Inventory & Exhaustive Checklist

### 2.1 Exhaustive Feature Checklist

Every discovered route, page, modal, drawer, tab, and backend module maps to a dedicated subsection below.

| # | Feature / Subfeature | Role(s) | UI Location / File | Verified Status |
| :--- | :--- | :--- | :--- | :--- |
| F01 | ID or Email Login, Role Tab Switcher & Role-Mismatch Hint | All | `/login` (`LoginPage.jsx`) | Implemented |
| F02 | Demo Accounts Switcher Panel (env-gated) | Public (Demo) | `/login` (`DemoAccountsPanel`) | Implemented (Env-Gated) |
| F03 | Forced First-Login Password Change Gate | All | `SetNewPasswordPage.jsx` | Implemented |
| F04 | Role-Guarded SPA Routing, Aliases & 404 Page | All | `useAppRoute.js`, `NotFoundPage.jsx` | Implemented |
| F05 | Navigation Shell (`Navbar`, `DesktopSidebar`, `MobileBottomNav`) | All | `App.jsx`, chrome components | Implemented |
| F06 | Notification Bell, Filters, Actionable Nudges & Auto-Expiry | All | `NotificationBell.jsx` | Implemented |
| F07 | Account Settings Drawer, Diet Sync, Ops Config & Logout-All | All | `AccountModal.jsx` | Implemented |
| F08 | Global Error Boundary, Toasts, Skeletons & SWR Cache | All | `ErrorBoundary.jsx`, `ToastContext.jsx`, `cache.js` | Implemented |
| F09 | My Meals — 4-Day Planning, Eat/Skip Toggle & Optimistic UI | `student` | `/meals` (`StudentDashboard.jsx`, `MealCard.jsx`) | Implemented |
| F10 | Bulk Skip ("Going Home") Multi-Meal Range Skip | `student` | `BulkSkipModal.jsx` | Implemented |
| F11 | Weekly Menu (7-Day Routine, Mode Previews & Poll Popover) | `student` | `/weekly-menu` (`WeeklyMenuPage.jsx`) | Implemented |
| F12 | My Meal QR Pass & Meal QR Quick Modal | `student` | `/qr` (`StudentMyQrView.jsx`, `MealQrModal.jsx`) | Implemented |
| F13 | Post-Cutoff Meal Transfer (`MT-...`) & Cancel | `student` | `TransferMealModal.jsx`, `/qr`, `MealCard.jsx` | Implemented |
| F14 | Post-Check-In Meal Rating & Feedback (1–5★ + 6 Categories) | `student` | `RateMealModal.jsx`, `MealCard.jsx` | Implemented |
| F15 | Hostel Student Wallet, Monthly Summary & CSV Statement | `student` | `/wallet` (`WalletPage.jsx`) | Implemented |
| F16 | Wallet Add Balance Top-Up Request Modal | `student` | `AddBalanceModal.jsx` | Implemented (Simulated Review) |
| F17 | Issue Guest Pass (`From → To` Range, `GP-...`) & Cancel/Refund | `student` | `GuestPassModal.jsx`, `/wallet` | Implemented |
| F18 | No-Show Awareness Nudge & Stats | `student` | `/wallet`, `AccountModal.jsx` | Implemented |
| F19 | Dish Choice Polls (Live/History, Vote, Flex Slots, CRUD, Tie/Zero) | `student`, `manager` | `/polls` (`PollsPage.jsx`) | Implemented |
| F20 | Special Meal Requests (Quote → Pay → Prepare / Auto-Refund) | `student`, `manager` | `/requests` (`SpecialRequestsPage.jsx`, `SpecialRequestCard.jsx`) | Implemented |
| F21 | Complaints & 7-Day SLA Grievance Escalation | `student`, `manager` | `/complaints` (`ComplaintsPage.jsx`, `ComplaintCard.jsx`) | Implemented (External Link) |
| F22 | Escalation Contacts Panel (Chief Warden + Odisha FS&CW) | `student`, `manager` | `EscalationContactsPanel.jsx` | Implemented |
| F23 | Missed-Meal & Sick-Care Support + Emergency Doctor Guide | `student`, `manager` | `WelfareCareSection.jsx`, `EmergencyDoctorGuide.jsx` | Implemented |
| F24 | Strict Mess Charter & Skip-Reason Insights | `student`, `manager` | `StrictCharterSection.jsx` | Implemented |
| F25 | Day Scholar Canteen QR Pass, Balance Status, Freeze & Rotate QR | `day_scholar` | `/pass` (`DayScholarDashboard.jsx`) | Implemented |
| F26 | Day Scholar 2-Step UPI Top-Up Request & Pending Cancellation | `day_scholar` | `/pass` (`DayScholarDashboard.jsx`) | Implemented (Simulated Review) |
| F27 | Day Scholar Shared Pass (`CS-...`), Expiry Countdown & Revoke | `day_scholar` | `/share` (`DayScholarDashboard.jsx`) | Implemented |
| F28 | Day Scholar Canteen Transactions Ledger | `day_scholar` | `/transactions` (`DayScholarDashboard.jsx`) | Implemented |
| F29 | Kitchen Prep Board, Dietary Counts & Live Slot Summary | `manager` | `/prep` (`ManagerPrepBoard.jsx`) | Implemented |
| F30 | Awaiting-Response Outreach (Search, Nudge, 30m Cooldown, Quick-Mark) | `manager` | `/prep` (`ManagerPrepBoard.jsx`) | Implemented |
| F31 | Surplus Pool Rescue Alerts & Donate Food Modal | `manager` | `/prep`, `DonateFoodModal.jsx` | Implemented (Click-to-Share) |
| F32 | Counter QR Scanner (`BarcodeDetector` + `html5-qrcode`, Manual Code) | `manager` | `/scanner` (`CounterScanner.jsx`) | Implemented |
| F33 | Emergency Walk-In Override & Canteen Quick-Deduct Pad | `manager` | `/scanner` (`CounterScanner.jsx`) | Implemented |
| F34 | Manager Top-Up Approvals Queue & Decline Reasons | `manager` | `/requests?section=topups` (`ManagerTopupsSection.jsx`) | Implemented |
| F35 | Forecast & Waste Analytics + Post-Meal Waste Logger | `manager` | `/analytics` (`AnalyticsPage.jsx`) | Implemented (Buffer Toggle Client-Only) |
| F36 | Menu Schedule, Preset Switcher & Link to Dish Poll | `manager` | `/menu` (`MenuManagerPage.jsx`) | Implemented |
| F37 | Accounts & Provisioning (Create, Edit, Reset PW, Freeze, Delete, CSV) | `manager` | `/users` (`ManagerUsersPage.jsx`, `ManageUserModals.jsx`, `ImportCsvModal.jsx`) | Implemented |
| F38 | Ingredient Inventory & Stock Transaction Ledger | `manager` | `/inventory` (`InventoryPage.jsx`) | Implemented |
| F39 | Smart Procurement Suggestions (Forecast-Linked Estimates) | `manager` | `/inventory` (`InventoryPage.jsx`) | Implemented (Estimates) |
| F40 | Food Safety Hygiene Checklist & Allergen Matrix | `manager` (`student` API) | `/inventory` (`InventoryPage.jsx`) | Implemented |
| F41 | Dean / Principal Executive Dashboard (Non-PII + Block Comparison) | `dean`, `manager` | `/executive` (`ExecutiveDashboardPage.jsx`) | Implemented |
| F42 | Food Waste Impact Calculator | `dean`, `manager` | `/executive` (`ImpactCalculatorSection.jsx`) | Implemented (Simulation) |
| F43 | Before-and-After Comparison Module | `dean`, `manager` | `/executive` (`BeforeAfterSection.jsx`) | Implemented (Illustrative) |
| F44 | Interactive 7-Step Product Walkthrough Modal | `dean`, `manager` | `WalkthroughModal.jsx` | Implemented |
| F45 | Append-Only Admin Audit Log Viewer | `dean`, `manager` | `/executive` (`Audit Log` tab) | Implemented |
| F46 | PDF Report Exports (4 A4 Report Types) | `manager`, `dean` (1 type) | `ExportPdfModal.jsx` | Implemented |
| F47 | Fresh-Start Reset & Demo Seed CLI (`scripts/reset_demo.py`) | CLI / Operator | `scripts/reset_demo.py` | Implemented |

---

### 2.2 Shared Authentication, Session & Global Shell Features

#### F01 — ID or Email Login, Role Tab Switcher & Role-Mismatch Hint
- **Purpose / Why:** Authenticates provisioned campus users using either their institutional ID or email while preventing accidental login on the wrong role portal.
- **Role / Location:** Public · `/login` ([LoginPage.jsx](frontend/src/pages/LoginPage.jsx)).
- **Step-by-step Operation:** Select role pill (`Hostel Student`, `Day Scholar`, `Manager`, or `Dean`) → enter `ID or Email` (`#auth-identifier`) and `Password` (`#auth-password`, show/hide toggle via `PasswordInput`) → click `Sign In as {Role Label}`.
- **Frontend Behavior:** Uses `noValidate` with inline field errors (`identifier` required non-empty, `password` required non-empty). Switching roles clears errors and `authNotice`. If backend returns a role-mismatch message matching `registered as a (Day Scholar|Hostel Student|Manager|Dean)`, a one-click role-switch pill appears. Displays an amber `authNotice` banner after session expiry.
- **Backend Behavior:** `POST /api/auth/login` trims and lowercases identifier, enforces in-memory sliding-window rate limit (`10` failures / `60s` per `<client_ip>:<identifier>` → `429` with `Retry-After`), matches `lower(User.email)` or `lower(User.student_id)`, checks bcrypt password (`<= 72` UTF-8 bytes), checks `expected_role`, clears failure bucket on success, and issues a 24h HS256 JWT (`typ: "access"`, `tv: token_version`).
- **Database Records:** Read-only (`users`).
- **Validations / Edge Cases:** Public self-registration (`POST /api/auth/register`) always returns `403 Forbidden`. Login returns `401` for unknown ID/bad password and `403` for role tab mismatch. Note: failed rate-limit counts reset on serverless cold start / across replicas.
- **Interactions:** `AuthContext`, `useAppRoute`, `clearAllCache()` on login.

#### F02 — Demo Accounts Switcher Panel (Env-Gated)
- **Purpose / Why:** Allows portfolio/institutional reviewers to preview the three operational roles without manually looking up test IDs, while staying hideable in live deployments.
- **Role / Location:** Public (Demo only) · `/login` (`DemoAccountsPanel`, rendered strictly when `import.meta.env.VITE_SHOW_DEMO_LOGIN === 'true'`).
- **Step-by-step Operation:** Switch between `Hostel`, `Day Scholar`, and `Manager` segmented pills → click `Fill Login →` to populate the real login form above (scrolls up on `<1024px` and focuses submit button), or click Copy ID / Copy Password pills (supports Clipboard API + `execCommand` fallback).
- **Frontend / Backend Behavior:** Never bypasses authentication; `Fill Login →` only populates React form inputs for standard `POST /api/auth/login`.
- **Important Caveats:** No `Dean` demo entry is included in `DemoAccountsPanel`. The password visibility toggle (`showPassword`) defaults to `true` (showing demo passwords in plaintext when the flag is enabled). Demo credential values are redacted from this document.

#### F03 — Forced First-Login Password Change Gate
- **Purpose / Why:** Ensures accounts provisioned or password-reset by a Manager replace their temporary password before accessing any dashboard.
- **Role / Location:** All roles when `user.must_change_password === true` · [SetNewPasswordPage.jsx](frontend/src/pages/SetNewPasswordPage.jsx) (rendered by `App.jsx` before all protected routes).
- **Step-by-step Operation:** Enter `Temporary Password`, `New Password (min 6 characters)`, and `Confirm New Password` → submit. Secondary `Sign out` button lets users exit.
- **Frontend / Backend Behavior:** Client validates non-empty current password, `newPassword.length >= 6`, match confirmation, and `current !== new`. Calls `POST /api/auth/change-password`, verifies bcrypt hash, stores new hash, sets `must_change_password = False`, returns refreshed `user`.
- **Database Records:** Updates `users.password_hash` and `users.must_change_password`.
- **Edge Case / Limitation:** Does **not** increment `users.token_version`, so other already-issued sessions remain valid until 24h expiry (unlike `POST /api/auth/logout-all` and Manager password reset).

#### F04 — Role-Guarded SPA Routing, Aliases & 404 Page
- **Purpose / Why:** Prevents unauthorized URL tampering (e.g., Day Scholar opening `/admin` or Student opening `/executive`) with zero flash of protected UI.
- **Role / Location:** All · [useAppRoute.js](frontend/src/hooks/useAppRoute.js), [NotFoundPage.jsx](frontend/src/pages/NotFoundPage.jsx).
- **Behavior:** Unauthenticated requests always `replaceState` to `/login`. Authenticated visits to `/` or `/login` redirect to role default (`student → /meals`, `day_scholar → /pass`, `manager → /prep`, `dean → /executive`). Cross-role prefixes redirect back to the user's dashboard with toast `"Restricted page — redirected to your dashboard."`. Single-segment aliases map cleanly (e.g., `/admin → /prep`, `/dean → /executive`, `/canteen → /pass`, `/hostel → /meals`). Unknown or multi-segment paths (e.g., `/meals/123`) render `NotFoundPage` with a button returning to the user's dashboard. Backend API routes enforce JWT + role dependencies independently.

#### F05 — Navigation Shell (`Navbar`, `DesktopSidebar`, `MobileBottomNav`)
- **Purpose / Why:** Keeps navigation persistent across tab switches, surfaces role-aware live badges, and optimizes thumb reach on mobile.
- **Role / Location:** All · [App.jsx](frontend/src/App.jsx), [Navbar.jsx](frontend/src/components/Navbar.jsx), [DesktopSidebar.jsx](frontend/src/components/DesktopSidebar.jsx), [MobileBottomNav.jsx](frontend/src/components/MobileBottomNav.jsx).
- **Behavior:**
  - `DesktopSidebar` (`w-64`, `hidden lg:flex`): grouped links with `aria-current="page"`, amber unread badge capped at `9+`, hover/focus chunk+data prefetch (`prefetchTab`). Bottom wallet preview card renders only for `day_scholar` when not on `/pass` (note: unreachable `Wallet` icon branch exists for non-day scholars).
  - `Navbar` (sticky `h-14 sm:h-16`): mobile brand + short title + balance pill (when `!isManager && !isDean && balancePaise != null`) + `NotificationBell` + account button; desktop breadcrumb + Manager `Open Scanner` CTA or Student `My Meal QR` CTA + `NotificationBell`.
  - `MobileBottomNav` (`lg:hidden`): fixed bar with `safe-area-inset-bottom`, up to 4 primary tabs + `More` bottom sheet (`role="dialog"`, backdrop/Escape close, body scroll lock) containing overflow tabs, Account, and Sign out.
- **Minor Gaps:** Student `qr` (`/qr`, `"My Meal QR"`) is in `mobilePrimary` and desktop `Navbar` CTA, **not** in `DesktopSidebar` groups. `liveBalancePaise` is fetched at shell startup only for `day_scholar` (not `student`, so mobile Navbar pill appears after visiting Meals/Wallet/bell action) and is not cleared when switching to `dean`.

#### F06 — Notification Bell, Filters, Actionable Nudges & Auto-Expiry
- **Purpose / Why:** Delivers actionable alerts across all roles with direct deep-linking and inline meal confirmation.
- **Role / Location:** All · [NotificationBell.jsx](frontend/src/components/NotificationBell.jsx).
- **Step-by-step Operation:** Tap bell icon → filter via `All (N)`, `Unread (N)`, or `Urgent (N)` → click any item to mark read and navigate directly to the relevant tab/section (`meals`, `qr`, `prep`, `transactions`, `pass`, `polls`, `requests?section=topups`, `requests?section=dishes`, `wallet`, `complaints?section=care`, `complaints?section=complaints`). Unread, unexpired student `meal_confirmation_nudge` / `cutoff_reminder_30m` cards also render inline `Keep Eating` and `Skip Meal` buttons. Header includes `Mark all read` and 2-tap `Clear all` → `Confirm`.
- **Backend Behavior:** `GET /api/notifications` (polled every `60s` while tab visible) first calls idempotent `_emit_due_cutoff_reminders()` (for `student`, meals closing within 30m with no explicit `MealPreference`) and `_emit_due_inventory_alerts()` (for `manager`, low stock or expiring `<= 3d` within 20h deduplication window). Returns up to 30 latest items + `unread_count` + `is_expired` flag when reminder meal cutoff has passed.
- **Frontend Normalization:** Cleans copy artifacts (`"IST IST"`, `"OVERDUE SLA #N:"`, `"1 plates"`, raw `staff_guards`/`ngo_volunteers`/`both`, trailing `.00` on `₹`).
- **Database Records:** `notifications` (reads/inserts/updates `is_read`/deletes all for user).
- **Quirk / Limitation:** `confirmClear` confirmation state does not reset if the popover is closed without clicking `Confirm`. Notification toggle preferences (`notify_*`) saved in `escalation_settings` are not currently checked by `notify_role()`.

#### F07 — Account Settings Drawer, Diet Sync, Ops Config & Logout-All
- **Purpose / Why:** Manages personal contact info, live dietary preferences (syncing to kitchen headcounts), password changes, manager operational/escalation config, and global session revocation.
- **Role / Location:** All · [AccountModal.jsx](frontend/src/components/AccountModal.jsx) (`ModalShell`, `max-w-md`).
- **Role Differences:**
  - **Student:** Fetches `GET /api/student/no-show-stats` to show monthly missed meals and est. waste kg. Read-only `Full Name`, `Student ID`, `Hostel Block`, `Room No` (*Managed by Mess Office*). Editable `Phone Number` (`maxLength=30`) and clickable-deselectable `Dietary Preference` pills (`Veg`, `Non-Veg`, `Eggetarian`, `Jain`).
  - **Manager:** Fetches `GET /api/complaints/contacts`; unlocks editable `Full Name` (`maxLength=100`) plus `Mess Operations & Escalation` (`mess_name`, `default_pickup_gate`, `chief_warden_name`, `chief_warden_phone`, `chief_warden_email`, and notification checkboxes `notify_7day_escalations`, `notify_new_complaints`, `notify_topup_requests`). Footer adds `Sign Out All Devices` (`POST /api/auth/logout-all`).
  - **Day Scholar / Dean:** Same read-only card + editable phone & dietary pills (quirk: `dean` currently sees student-styled `"Student ID"`, `"Dietary Preference"`, and `"Managed by Mess Office."` labels).
- **Backend Behavior:** `PATCH /api/auth/me` enforces read-only identity fields for non-managers (`name`, `hostel_block`, `room_no` ignored). Managers save profile and then `PATCH /api/manager/complaints/contacts` (no rollback if second call fails). Save invalidates `prep-board`, `prep-summary`, `api:manager:today-prep`, `api:manager:users:`, and `managed-users`. `POST /api/auth/logout-all` bumps `users.token_version`.
- **Validations / Quirks:** `Save Settings` disabled when `!isDirty`. Password section uses `noValidate` and skips client-side check for empty `currentPassword` (server enforces `401`). Students see a next-open-meal notice if any upcoming meal is locked and not ended.

#### F08 — Global Error Boundary, Toasts, Skeletons & SWR Cache
- **Location:** [ErrorBoundary.jsx](frontend/src/components/ErrorBoundary.jsx), [ToastContext.jsx](frontend/src/context/ToastContext.jsx), [Skeletons.jsx](frontend/src/components/Skeletons.jsx), [cache.js](frontend/src/cache.js), [api.js](frontend/src/api.js).
- **Shared UI Primitives:** [ModalShell.jsx](frontend/src/components/ModalShell.jsx) (portal dialog, scroll lock, Escape close), [GlassControls.jsx](frontend/src/components/GlassControls.jsx) (`GlassSegmented`, `GlassChips`, `GlassSelect`, `InfoModal`), [PasswordInput.jsx](frontend/src/components/PasswordInput.jsx) (eye toggle), [Collapsible.jsx](frontend/src/components/Collapsible.jsx) (CSS grid-row accordion), [InlineErrorBanner.jsx](frontend/src/components/InlineErrorBanner.jsx) (retry banner), and [StatusPill.jsx](frontend/src/components/StatusPill.jsx) (`DayTagBadge`, `LedgerPill`).
- **Behavior:** `ErrorBoundary` catches render crashes per route key with `Try again` and `Reload app`. `ToastContext` stacks up to ~3 deduplicated toasts (`emerald`, `rose` assertive alert, `amber`, `stone`), pauses auto-dismiss (`3800ms`) on hover. `cache.js` provides an in-memory `Map` SWR cache (15m GC, max ~120 entries, inflight deduplication, mutation version counter guarding against stale overwrites). `api.js` enforces 15s default timeout (`30s` PDF), strips FastAPI `"Value error, "` prefixes, and calls the global 401 handler.
- **Technical Quirk:** Cached GET helpers accept `opts = {}` but do not forward `opts.signal` into `apiRequest`.

---

### 2.3 Hostel Student Features (`student`)

#### F09 — My Meals: 4-Day Planning, Eat/Skip Toggle & Optimistic UI
- **Purpose / Why:** Lets residents manage daily meal attendance up to 4 days ahead (`Today + 3 days`), earn skip credits before server-enforced IST cutoffs, and see live poll/transfer/check-in status.
- **Role / Location:** `student` · `/meals` ([StudentDashboard.jsx](frontend/src/pages/StudentDashboard.jsx), [MealCard.jsx](frontend/src/components/MealCard.jsx)).
- **Step-by-step Operation:** Filter by day pill or `All 4 Days` → review menu items, Veg/Egg/Non-Veg dots, single cutoff line, and live amber countdown (shown strictly inside final `60` minutes) → flip segmented toggle between `Eating` (default) and `Skip` → optionally pick a skip reason (`SKIP_REASON_OPTIONS`, 8 choices) and note (`maxLength=300`) → confirm. Post-cutoff cards lock the toggle and expose `QR` and `Transfer` buttons (until serving ends).
- **Frontend Behavior:** Loads `getUpcomingMeals`, `getWallet`, `getServerTime`, `getPolls('all')`, and `getMyMealRatings` in parallel; syncs a 1s clock to server UTC. Displays 4 KPI tiles (`Wallet Balance` with client-calculated monthly saved total, `Upcoming Eating`, `Skipped`, `Next Cutoff`), collapsible `"How Meals & Credits Work"` guide, and pending nudge action bars. `handleToggle` applies **optimistic UI** updates to meals and wallet KPIs, rolling back on API failure.
- **Backend Behavior:** `GET /api/meals/upcoming` returns un-ended meals for `[today_ist, today_ist + 3]` with fresh signed `meal_qr` JWT + compact HMAC `PM-<uid>-<tag>` code, `is_poll_slot`, `allergens`, transfer state, and check-in state (also triggers `auto_finalize_expired_polls`). `POST /api/meals/{meal_id}/preference` acquires row lock (`SELECT ... FOR UPDATE` on Postgres / `BEGIN IMMEDIATE` on SQLite), verifies `UTC_NOW < cutoff_at` (`403`), blocks edits after check-in (`400`), credits `meal.credit_value_paise` (`opt_out_credit`) or reverses the **exact net credit previously granted** (`opt_in_reversal`, failing `400` if balance is insufficient), deletes open Dish Poll votes on skip, notifies managers if `skip_reason == 'unwell_sick'`, and marks cutoff/nudge notifications read.
- **Database Records:** `meal_preferences`, `credit_ledger`, `meal_poll_votes` (deleted on skip), `notifications`.
- **Edge Cases / Bugs:** `visibilitychange` and boundary re-fetches call `loadMeals()` without `force: true`, so cached 30s results may briefly persist. `setPreference` does not invalidate `wallet-page-bundle` or `student-qr-bundle`.

#### F10 — Bulk Skip ("Going Home") Multi-Meal Range Skip
- **Purpose / Why:** Lets students travelling home skip a contiguous range of open meals in one tap with exact credit preview.
- **Role / Location:** `student` · `Bulk Skip` button on `/meals` ([BulkSkipModal.jsx](frontend/src/components/BulkSkipModal.jsx)).
- **Step-by-step Operation:** Select `From Meal` and `To Meal` among open non-checked-in meals → choose reason chip & optional note → inspect live preview (count, slot breakdown, total credits, already-skipped exclusions) → confirm. Selecting `unwell_sick` or `fasting` shows a `"Request one"` link to `/requests`.
- **Backend Behavior:** `POST /api/meals/bulk-skip` locks user row, iterates meals in date/time order, skips meals where `now < cutoff` and not checked in and not already skipped, appends `opt_out_credit` entries with running balance snapshots, deletes open poll votes, and marks reminders read. Raises `403` only if all selected meals were locked and none were newly skipped or already skipped.
- **Quirk:** Calls `onClose?.()` directly after submit, bypassing `ModalShell` exit animation; does not invalidate `api:manager:today-prep`.

#### F11 — Weekly Menu (7-Day Routine, Mode Previews & Poll Popover)
- **Purpose / Why:** Separates the static Monday–Sunday routine reference from daily attendance planning on `/meals`.
- **Role / Location:** `student` · `/weekly-menu` ([WeeklyMenuPage.jsx](frontend/src/pages/WeeklyMenuPage.jsx)).
- **Step-by-step Operation:** Switch filter pills (`All`, `Regular`, `Special / Festive`, `Exam Week`). On `All`/`Regular`, desktop shows the Mon–Sun table (today highlighted with `Today` badge and tinted row) and mobile shows collapsible day cards. Clicking a `Student Poll` badge navigates straight to `/polls` if live, or opens a portal popover displaying the default dish and candidate options if closed.
- **Backend Behavior:** `GET /api/menu/weekly` returns canonical `REGULAR_WEEKLY_MENU`, `EXAM_WEEK_MENU`, `FESTIVE_SPECIAL_MENU`, `today_weekday`, `today_date`, and live overlays (`day_tag`, `poll_slots`, `active_poll_slots`, `poll_details`) for the next 7 IST days.
- **Quirk:** The candidate-options popover closes on any capture-phase `scroll` event.

#### F12 — My Meal QR Pass & Meal QR Quick Modal
- **Purpose / Why:** Displays the student's scannable QR code and short backup pass code (`PM-<uid>-<tag>`) plus active sent/received meal transfers.
- **Role / Location:** `student` · `/qr` ([StudentMyQrView.jsx](frontend/src/pages/StudentMyQrView.jsx)) & quick modal ([MealQrModal.jsx](frontend/src/components/MealQrModal.jsx)).
- **Behavior:** Auto-selects the serving-now or next upcoming eating untransferred meal, displays `QRCodeSVG` (`pass_code || qr_token`, dimmed if `is_ended`), `PassCodeBadge` with copy button, and Name/ID. If transfers exist, switches to a 2-column layout listing received `MT-...` passes (with QR code, sender, copy button) and sent transfers (with `Cancel` button when active).
- **Quirk / Gap:** `MealQrModal.jsx` only shows `Opted Out (Blocked)` vs `Confirmed Eating` (omits transferred/ended notices). `PassCodeBadge.jsx` has no `execCommand` clipboard fallback.

#### F13 — Post-Cutoff Meal Transfer (`MT-...`) & Cancel
- **Purpose / Why:** Rescues locked booked meals by transferring the single-use pass to a classmate instead of wasting cooked food (zero money moves).
- **Role / Location:** `student` · `Transfer` button on locked eating `MealCard` → [TransferMealModal.jsx](frontend/src/components/TransferMealModal.jsx); status/cancel in `/qr` and `MealCard`.
- **Step-by-step Operation:** Enter recipient's PlateWise student email → pick purpose (`Friend opted out` or `Friend has a guest`) → optional note (`maxLength=200`) → submit → receive single-use `MT-...` QR & code. Sender can cancel before serving ends.
- **Backend Behavior:** `POST /api/transfers` requires `cutoff_at <= now < ends_at`, sender not skipped, not checked in, no existing active/used transfer, recipient exists, `role == 'student'`, and `recipient != sender`. Creates `meal_transfers` row with `MT-<24-hex>` code and notifies recipient. `POST /api/transfers/{id}/cancel` checks ownership, `status == 'active'`, and `now < ends_at`.
- **Database Records:** `meal_transfers`, `notifications`.
- **Bug / Gap:** `createTransfer` and `cancelTransfer` in `api.js` do **not** invalidate `api:meals:`, `student-meals-bundle`, or `student-qr-bundle`, so `/meals` and `/qr` can show stale state for up to 30s.

#### F14 — Post-Check-In Meal Rating & Feedback
- **Purpose / Why:** Collects genuine, verified student food-quality ratings (no fabricated ratings) to power satisfaction trends and Dish Poll suggestions.
- **Role / Location:** `student` · `Rate` / `X★ Rated` button on checked-in `MealCard` → [RateMealModal.jsx](frontend/src/components/RateMealModal.jsx).
- **Step-by-step Operation:** Pick required overall rating (`1–5★`), optional ratings across 6 categories (`taste`, `quality`, `quantity`, `temperature`, `hygiene`, `menu_preference`), and optional comment (`maxLength=600`) → submit.
- **Backend Behavior:** `POST /api/meals/{meal_id}/rating` strictly verifies a `MealCheckin` row exists for `(meal_id, user_id)` (`403` otherwise) and enforces unique `(user_id, meal_id)` (`409` duplicate). Manager/Dean views (`GET /api/manager/ratings/summary`) return strictly anonymous aggregates (zero student IDs or names).
- **Database Records:** `meal_ratings`.
- **Quirk:** Optional category stars cannot be deselected back to unset once clicked.

#### F15 — Hostel Student Wallet, Monthly Summary & CSV Statement
- **Purpose / Why:** Exposes the student's append-only `credit_ledger`, monthly cash-flow summary, top-up history, and downloadable CSV statement.
- **Role / Location:** `student` · `/wallet` ([WalletPage.jsx](frontend/src/pages/WalletPage.jsx)).
- **Behavior:** Balance hero card with directional flash ring, monthly skipped count, non-punitive `no_show_nudge`, `Add Balance` & `Issue Guest Pass` CTAs, pending top-up request cards (with `Cancel`), Guest Pass QR grid (with `Cancel & Refund` pre-cutoff), 4 client-computed IST monthly tiles (`Monthly Credits`, `Monthly Debits`, `Refunds`, `Net Change`), `"Download CSV Statement"` (`platewise-wallet-statement.csv`), explicit demo notice (*"Top-up verification uses manual reference review — no live payment gateway is connected."*), and responsive ledger cards/table showing actor label and `previous → new` balance.
- **Edge Cases / Gaps:** CSV export quotes values but does not neutralize spreadsheet formula-injection prefixes (`=`, `+`, `-`, `@`). Guest pass cancellation checks `upcomingMeals`; an unused pass for a past meal drops out of `upcomingMeals` and continues displaying `active` with no cancel button. `LedgerPill` lacks an `amber` branch.

#### F16 — Wallet Add Balance Top-Up Request Modal
- **Purpose / Why:** Submits a manual top-up request (`₹10–₹5,000`) for Mess Manager verification.
- **Role / Location:** `student` · [AddBalanceModal.jsx](frontend/src/components/AddBalanceModal.jsx).
- **Step-by-step Operation:** Pick quick chip (`+ ₹100`, `+ ₹200`, `+ ₹500`, `+ ₹1,000`) or enter custom amount → choose method (`UPI` showing hardcoded demo ID `platewise.mess@upi` + copy button + UTR field; `Cash` showing optional receipt no.; `Bank Transfer` showing IMPS/NEFT note + transaction ref) → submit.
- **Backend Behavior:** `POST /api/wallet/topups` creates a `pending` `wallet_topups` record and notifies managers. Balance is **never** modified until a Manager approves it.
- **Quirk:** The UPI reference input label states `"(12 digits)"` without enforcing a 12-digit regex; demo UPI ID is static text.

#### F17 — Issue Guest Pass (`From → To` Range, `GP-...`) & Cancel/Refund
- **Purpose / Why:** Lets residents purchase prepaid guest meals from their wallet across up to 7 consecutive days for one meal slot.
- **Role / Location:** `student` · [GuestPassModal.jsx](frontend/src/components/GuestPassModal.jsx), `/wallet`.
- **Step-by-step Operation:** Pick 1 of 4 slot cards (`Breakfast ₹45`, `Lunch ₹60`, `Evening Snacks ₹30`, `Dinner ₹60`) → set `From` and `To` dates (`max 7 days`; auto-bumps `From` to tomorrow if today's slot ended/closed) → enter `Guest Name` & `Guests per Day` (`1–3`) → inspect live formula (`days × rate × qty`), expiry IST timestamp, and pre-cutoff refund deadline → submit.
- **Backend Behavior:** `POST /api/guest-passes/range` locks user row, auto-creates missing `Meal` rows from the Regular preset, validates `now < ends_at` (`400`), `now < cutoff_at` (`403`), and `balance >= total_cost` (`400`), creates `GP-<token>` rows, and appends `guest_pass_debit` entries atomically. Single-pass `POST /api/guest-passes` and `POST /api/guest-passes/{id}/cancel` (full refund matching exact debit prior to cutoff) are also exposed.
- **Minor Gap:** `GuestPassModal.jsx` hardcodes slot prices/cutoffs locally instead of reading `/api/schedules/standard`.

#### F18 — No-Show Awareness Nudge & Stats
- **Purpose / Why:** Encourages waste reduction without fines by showing how many booked meals were missed in the current IST month.
- **Role / Location:** `student` · `/wallet`, `AccountModal.jsx` (`GET /api/student/no-show-stats`).
- **Calculation:** Counts ended meals this IST month where `meal.starts_at >= user.created_at` and the student neither skipped, checked in (`student` / `emergency_walkin`), nor had a `used` outgoing transfer. Estimates waste at **`0.30 kg` per no-show** (`ESTIMATED_KG_PER_NO_SHOW` in `rescue.py`).

#### F19 — Dish Choice Polls (Student & Manager)
- **Purpose / Why:** Runs nightly (`6:00 PM – 10:00 PM IST`) next-day polls and `24h`/`48h` advance **Flex Slot** / `weekly_swap` polls to let eating students decide dishes.
- **Role / Location:** `student`, `manager` · `/polls` ([PollsPage.jsx](frontend/src/pages/PollsPage.jsx)).
- **Student Actions:** Two tabs — `Live Polls (N)` (default) and `History (N)`. Eating-only voting (`skipped` students blocked) with **optimistic UI** vote updates and rollback on error; votes can be changed until `closes_at`. Collapsible `"How voting works"` guide.
- **Manager Actions:** Toggle `Tonight's Polls` (`scope=today`) vs `All Polls` (`scope=all`). `Create Poll` modal (date up to +7d, `Meal Slot` or `Weekly Swap`, slot picker, window `4h Nightly` / `24h Flex` / `48h Flex`, `auto_apply_winner` checkbox default `true`, 2–6 options with optional `diet_tag`). Edit title/auto-apply (options lock once `total_votes > 0`), `Close Now` (marks `closed_early`), tie-break dropdown / `Keep Default (Option 1)` on zero votes, `Apply Winner to Menu`, and `Delete` (confirmation modal).
- **Backend Behavior:** `POST /api/polls/{id}/vote` locks user row, checks `opens_at <= now < closes_at` and not skipping, upserts `meal_poll_votes`. `auto_finalize_expired_polls` closes clear leaders (applies to `meals.menu_items` only if `auto_apply_winner`), flags exact ties with a manager notification (`poll_tie_needs_review`), and leaves zero-vote polls open for manual fallback.
- **Bugs / Quirks:** (1) `upcomingStudentPolls` is calculated in `useMemo` but never rendered (scheduled polls are hidden from students until open). (2) Frontend validates `>= 2` options but does not reject duplicate option text (DB unique constraint catches it on submit). (3) Selecting `weekly_swap` without changing `windowHours` creates a `4h` flex poll instead of `24h`. (4) `inferDietTag` defaults unrecognized untagged dish labels to `veg`. (5) Clicking the already-selected vote option still fires a `POST` request.

#### F20 — Special Meal Requests (Quote → Pay → Prepare / Auto-Refund)
- **Purpose / Why:** Supports paid off-menu dishes, fasting/vrat plates, sick/bland diets, and early/late packs with strict quote-then-pay protection.
- **Role / Location:** `student`, `manager` · `/requests` ([SpecialRequestsPage.jsx](frontend/src/pages/SpecialRequestsPage.jsx), [SpecialRequestCard.jsx](frontend/src/components/SpecialRequestCard.jsx)).
- **Student Flow:** Pick Request Type (`Off-Menu Dish`, `Fasting / Vrat Plate`, `Sick / Bland Diet`, `Early/Late Meal Pack`), Diet (`Veg`/`Egg`/`Non-Veg`), dish name (`min 2`), date (default tomorrow), slot, and note → submits as `pending_approval` (note prefixed `[Type · Diet]`). After Manager quotes a price (`awaiting_payment`), student clicks `Pay ₹X.XX` (wallet balance checked) or `Cancel` (confirm modal). Unpaid past-date cards display `Expired · Unpaid`.
- **Manager Flow:** Under `Special Dishes` tab: `Accept & Request Payment` (sets price > `0` + note) or `Decline` (reason required). After `paid`: `Start Preparing` → `Mark Prepared`, or `Not Prepared & Refund` (mandatory reason; automatically refunds exact `special_request_debit` paise via `special_request_refund`).
- **Database Records:** `special_requests`, `credit_ledger`, `notifications`.
- **Gaps:** Date input `#sr-date` has no client-side `min`/`max` guard. Manager `pendingDishCount` badge counts `pending_approval` + `paid` (omits `preparing` and `awaiting_payment`).

#### F21 — Complaints & 7-Day SLA Grievance Escalation
- **Purpose / Why:** Guarantees student-owned grievance resolution and automatic escalation of unresolved issues after 7 days.
- **Role / Location:** `student`, `manager` · `/complaints` ([ComplaintsPage.jsx](frontend/src/pages/ComplaintsPage.jsx), [ComplaintCard.jsx](frontend/src/components/ComplaintCard.jsx)).
- **Student Flow:** File complaint (`category`, `severity`, `title` min 3, `description` min 10, optional up to **2 filename-only demo photos** appended as text). Track SLA age/remaining days. Once reviewed, click `Confirm & Resolve` (with optional 1–5★ `resolution_rating`), `Not Resolved / Follow Up` (`>= 3` chars), or escalate manually to **Chief Warden** or **FS&CW Odisha** (internal log + copy summary + external link).
- **Manager Flow:** Filters (`All`, `Active`, `Escalated`, `Resolved`), sorted escalated-first then urgency. Actions: `Mark In Progress` (`in_review`) or `Post Update` (`action_taken`). **Cannot** mark `resolved` (API enforces `400` / service rejects any status outside `in_review`/`action_taken`).
- **Backend Behavior:** `auto_escalate_overdue_complaints` transitions `open`/`in_review`/`action_taken` tickets older than `7 days` (`168h`) to `escalated_overdue`, logs `complaint_escalation_logs` (`auto_7day_sla`), and notifies both student and managers.
- **Bugs / Gaps:** Client `URL.createObjectURL(f)` previews are never revoked (minor memory leak). Escalate buttons read `followUpNote` state even when the follow-up accordion is collapsed. Optional `resolutionRating` stars cannot be cleared once picked. `Copy Summary` fails silently if clipboard permission is denied.

#### F22 — Escalation Contacts Panel
- **Role / Location:** `student`, `manager` · Collapsible accordion in `/complaints` ([EscalationContactsPanel.jsx](frontend/src/components/EscalationContactsPanel.jsx)).
- **Behavior:** Displays Level 1 Chief Warden (`tel:`, `mailto:`, SLA hours) and Level 2 Govt Portal (`portal_name`, external `portal_url`). Managers edit inline (`PATCH /api/manager/complaints/contacts`).
- **Edge Case:** Local form state initializes once on mount and won't re-sync if `contacts` updates externally.

#### F23 — Missed-Meal & Sick-Care Support + Emergency Doctor Guide
- **Role / Location:** `student`, `manager` · `/complaints?section=care` ([WelfareCareSection.jsx](frontend/src/components/WelfareCareSection.jsx), [EmergencyDoctorGuide.jsx](frontend/src/components/EmergencyDoctorGuide.jsx)).
- **Behavior:** Top cards show Campus Medical Desk (manager-editable name/phone/email/infirmary location), 24×7 Odisha/India helplines (`108`, `112`, `104`), food-poisoning red flags, non-prescription supportive-care guide, and explicit medical disclaimer. Students submit `sick_care_meal`, `first_aid_referral`, `food_shortage`, or `late_arrival_valid` requests (plus a quick `"Report Suspected Food Poisoning (Urgent Referral)"` prefill button that scrolls without auto-submitting). Managers resolve via `Decline`, `Arrange Food / Care` (`approved_fulfilled`), or `Compensate Credit` (`compensated`, appends `missed_meal_compensation` to `credit_ledger`).
- **Backend Validations:** `food_shortage` blocks skipped or already-checked-in meals; max 1 compensation per `(student, meal)`.
- **Gaps:** No standalone refresh button inside `WelfareCareSection`, and parent Refresh does not reload care requests. `EmergencyDoctorGuide` returns `null` if `/api/welfare/medical-guide` fails.

#### F24 — Strict Mess Charter & Skip-Reason Insights
- **Role / Location:** `student`, `manager` · `/complaints?section=rules` ([StrictCharterSection.jsx](frontend/src/components/StrictCharterSection.jsx)).
- **Behavior:** Renders `PW-01` through `PW-04` charter rules, sick-care provisions, and medical disclaimer from `GET /api/welfare/charter`. Managers additionally see `GET /api/manager/welfare/summary` (pending care, urgent medical, total compensated ₹, and skip-reason breakdown).
- **Gap:** Students see an empty container (no skeleton/error) if `charter` fails or is still loading.

---

### 2.4 Day Scholar Features (`day_scholar`)

All Day Scholar routes live inside [DayScholarDashboard.jsx](frontend/src/pages/DayScholarDashboard.jsx) and are strictly isolated from hostel mess endpoints (`403` across meals, polls, requests, complaints, transfers, wallet, guest passes).

#### F25 — Canteen QR Pass, Balance Status, Freeze & Rotate QR
- **Route:** `/pass`.
- **Behavior:** Displays `QRCodeSVG` (`pass_code || qr_token`, keyed by `qr_version`), rotating backup code `CP-<uid>-<tag>` (`PassCodeBadge`), live balance with directional flash ring, and status pill (`Active` ≥ ₹50, `Low Balance` < ₹50, `Frozen`, `Empty` ₹0). Frozen/empty dims QR (`opacity-30 grayscale`) with warning overlay. `Freeze Pass` and `Rotate QR` open confirmation modals (`POST /api/canteen/freeze`, `POST /api/canteen/rotate-qr` which bumps `canteen_qr_version` to invalidate screenshots/old `CP-` codes). `Unfreeze Pass` executes immediately without confirmation.

#### F26 — 2-Step UPI Add Balance (Top-Up) & Pending Cancellation
- **Route:** `/pass`.
- **Step-by-step Operation:** Step 1: pick `+ ₹100`, `+ ₹200`, `+ ₹500`, `+ ₹1,000` or custom (`₹10–₹5,000`) → `Continue`. Step 2: displays static demo UPI ID `platewise.canteen@upi` → enter `UTR` (`min 6` chars) and optional filename-only receipt screenshot (never uploaded; appended as text `· Receipt: <name>` truncated to 160 chars) → `Submit for Approval` (`POST /api/wallet/topups`, `payment_method='upi'`). Up to 3 pending requests display with `Cancel` buttons.
- **Note:** Unused `topupCanteen` (`POST /api/canteen/topup`) remains in `api.js` but is disabled in production via `ALLOW_DIRECT_CANTEEN_TOPUP=false` (`403`).
- **Minor Bugs:** Remove-screenshot `<button>` sits inside a `<label>`. `step="1"` blocks paise decimals even though `rupeesStringToPaise` supports 2 decimals. More than 3 pending top-ups are silently clipped.

#### F27 — Shared Canteen Pass (`CS-...`), Expiry Countdown & Revoke
- **Route:** `/share`.
- **Step-by-step Operation:** Enter optional recipient label (`max 100`), spending limit (`₹1–₹5,000`, `<= balance`), expiry chip (`30m`, `1h`, `4h`, `24h`), and toggle `Single-Use` (default ON) vs `Multi-Use until cap` → `Create Shared Pass` (`POST /api/canteen/shares`). Renders QR + `CS-<24-hex>` code, remaining limit, live countdown, `Copy`, and one-tap `Revoke` (`POST /api/canteen/shares/{id}/revoke`).
- **Backend Behavior:** Auto-expires stale shares on read (`_expire_stale_shares`). Redemption checks `status`, `expires_at`, `owner.canteen_frozen`, `remaining`, and `owner.canteen_balance_paise` under lock order `(owner → shared_pass)`.
- **Minor Gap:** Header `activeShares` count does not exclude expired-but-unreaped shares; `Create Shared Pass` isn't disabled when balance is `₹0` (submit returns error).

#### F28 — Canteen Transactions Ledger
- **Route:** `/transactions`.
- **Behavior:** Reads `pass.transactions` (latest 50 entries from `GET /api/canteen/pass`). Responsive stacked mobile cards / desktop table displaying timestamp, type badge (`topup`, `canteen_scan`, `shared_scan`, `refund`), share code, actor label, `previous → after` balance, and signed delta. No search, filter, or pagination.
- **Minor Bug:** Unknown `tx_type` falls into the ternary fallback styled rose instead of neutral stone.

---

### 2.5 Mess Manager & Operations Features (`manager`)

#### F29 — Kitchen Prep Board, Dietary Counts & Live Slot Summary
- **Purpose / Why:** Gives kitchen staff and managers unified daily meal preparation counts, live dietary breakdowns, guest counts, and check-in progress.
- **Role / Location:** `manager` · `/prep` ([ManagerPrepBoard.jsx](frontend/src/pages/ManagerPrepBoard.jsx)).
- **Behavior:** 4-slot today strip → selected meal banner (`Prepare {n} Plates`, `+ {n} unconfirmed pending`, `cooking_formula_note`, live `dietary_counts` chips `Veg`/`Non-Veg`/`Egg`/`Jain` excluding skipped students, serving window & cutoff) → 4 KPI tiles (`Confirmed Eating`, `Guest Passes` + scanned, `Skipped`, `Not Responded`) → 7-day schedule grid (day-header `DayTagBadge`, confirmed/served/pending counts, poll status; click selects meal and scrolls to Surplus). Auto-refreshes every `30s` while tab visible.
- **Note:** Keyword-based special-diet counts (`Fasting Plate`, `Sick Diet`) inspect `/fast|vrat/i` and `/sick|khichdi|bland|fever|diet/i` on `special_requests` text.

#### F30 — Awaiting-Response Outreach (Search, Nudge, 30m Cooldown, Quick-Mark)
- **Location:** `/prep` ([ManagerPrepBoard.jsx](frontend/src/pages/ManagerPrepBoard.jsx)).
- **Behavior:** Client-side search by name/Student ID/block/room/phone; shows first 5 rows with `Show all` toggle (`max-h-[420px]`). Actions: `Message`, `Call` (`tel:` link + logged attempt), `Message All Pending`, and inline `Eating` / `Skip` quick-mark segmented buttons. Dispatch banner shows `Copy Text`, `Open SMS`, `WhatsApp`, and `Dial`.
- **Backend Behavior:** `POST /api/manager/meals/{meal_id}/nudge` enforces pre-cutoff and **`30-minute` cooldown** per `(meal_id, user_id)` in `meal_confirmation_nudges`, writes in-app notification, and returns `tel:`/`sms:`/`wa.me` links. `POST /api/manager/meals/{meal_id}/mark-response` calls `set_meal_preference` directly.

#### F31 — Surplus Pool Rescue Alerts & Donate Food Modal
- **Location:** `/prep` + [DonateFoodModal.jsx](frontend/src/components/DonateFoodModal.jsx).
- **Behavior:** Surplus panel locks before `selectedMeal.starts_at` (`"Surplus rescue opens at {time} when serving begins."`). Displays `unclaimedPrepared = max(0, preparedPlates - checkedIn)`. Allows selecting target (`both`, `staff_guards`, `ngo_volunteers`), plates (`1..5000`), pre-filled manager contact, pickup note, and status transitions (`alerted → claimed → distributed`). `Donate Food` modal adds multi-select groups (`NGO Volunteers`, `Workers & Staff`, `Families in Need`), `Veg / Non-Veg / Mixed` chip (auto-inferred via keyword regex), `+5/+10/+20` plate buttons, `Pickup Before`, `Pickup Spot` (default `default_pickup_gate`), `"Food Safety Handover Verified"` checkbox, and success screen with `Copy Message`, `Share via WhatsApp`, and `SMS`.
- **Bugs / Gaps:** `handoverNote` state in `DonateFoodModal.jsx` is sent to the API with no UI input field. `foodSafetyChecked` is not required before submit and is omitted from the WhatsApp share message. `alertPlates` defaults to `1` even when `unclaimedPreparedCount === 0`. Hardcoded plural `"plates"`/`"students"` in two toasts. `deriveTargetGroup()` maps `families_in_need` to `'both'`.

#### F32 — Counter QR Scanner (Dual Engine + Manual Pass Code)
- **Purpose / Why:** High-speed, payment-app-style continuous queue scanning at dining hall and canteen counters.
- **Role / Location:** `manager` · `/scanner` ([CounterScanner.jsx](frontend/src/pages/CounterScanner.jsx)).
- **Mode Switch:** `Hostel QR` (select meal slot from `meals.slice(0, 30)`) vs `Canteen Pass` (quick presets `₹20`/`₹40`/`₹60`/`₹100` + custom `₹1–₹5,000`).
- **Engine & Fallback:**
  1. **Primary:** Native `BarcodeDetector` (`qr_code` only) over `getUserMedia` (`environment`, `1280×720`, `focusMode: 'continuous'`, `zoom: 1`, torch capability check), polled every `100ms`.
  2. **Fallback:** Dynamic `import('html5-qrcode')` (`QR_CODE` only, `fps: 15`, 80% centered `qrbox`), rear camera fallback enumeration.
  3. **Gallery Upload:** `BarcodeDetector` on `createImageBitmap`, falling back to `scanFileV2`, with automatic white-padded `1024px` PNG retry.
  4. **Manual Pass Code Drawer:** Uppercases input (`PM-`/`GP-`/`MT-`/Student ID for hostel; `CP-`/`CS-` for canteen; optional canteen order note).
- **Queue Feedback:** Continuous camera (no restart between scans), **`3000ms` duplicate cooldown**, **`1500ms` auto-reset** green/red overlay, Web Audio chimes, haptic vibration, camera-denied fallback (`Retry Camera` + `Upload Photo`), desktop `Recent Scans` (last 8 in memory) + `Scanned: X / Y`.
- **Bugs / Gaps:** (1) `isNetErr` regex checks `TypeError` / `failed to fetch|network`, which misses `ApiError('Unable to reach PlateWise server...', 0)`. (2) `recentScans` is in-memory only (lost on unmount). (3) `canteenNote` input is only inside the manual drawer. (4) Gallery upload and manual submit bypass the 3s duplicate cooldown. (5) Manual drawer lacks Escape key & focus trap (`createPortal`, not `ModalShell`).

#### F33 — Emergency Walk-In Override & Canteen Quick-Deduct Pad
- **Location:** `/scanner` ([CounterScanner.jsx](frontend/src/pages/CounterScanner.jsx)).
- **Behavior:** On `OPTED_OUT_BLOCK` with `user_id`, scanner displays `"Emergency Walk-In (-₹X)"` (`POST /api/manager/checkin/emergency-walkin`), atomically debiting the exact net opt-out credit (`walkin_penalty`) and recording `checkin_type='emergency_walkin'`. Canteen mode scans `canteen_qr` JWT, `CP-`, or `CS-` and deducts via `POST /api/manager/canteen/redeem`.
- **Bug / Gap:** `handleEmergencyWalkin` does not update local `sessionCounts` or `recentScans`.

#### F34 — Manager Top-Up Approvals Queue
- **Location:** `/requests?section=topups` ([ManagerTopupsSection.jsx](frontend/src/components/ManagerTopupsSection.jsx)).
- **Behavior:** 3 KPI tiles (`Pending`, `Approved Today`, `Declined`), status filter chips (`pending`/`approved`/`declined`/`all`, default `all`). Shows student ID, role pill, copyable UTR, method, amount, reviewer audit footer. Pending cards offer `Verify & Credit ₹X` (immediate approval — no confirm modal) and `Decline` modal (4 presets or custom reason min 5 chars).
- **Backend Behavior:** `POST /api/manager/wallet/topups/{id}/review` locks user & top-up rows, credits `canteen_balance_paise` + `canteen_transactions` for `day_scholar` OR appends `wallet_topup` to `credit_ledger` for `student`, writes `admin_audit_logs`, and notifies student.
- **Minor Bug:** Typing custom decline text silently overrides a highlighted preset chip. No receipt image viewer (filename-only demo).

#### F35 — Forecast & Waste Analytics + Post-Meal Waste Logger
- **Role / Location:** `manager` · `/analytics` ([AnalyticsPage.jsx](frontend/src/pages/AnalyticsPage.jsx)).
- **Behavior:** Range toggle (`7 Days`, `30 Days`, `All Time`), `Export PDF`, 3 KPI cards, Recharts `7-Day Demand Forecast` (`BarChart`, up to 12 upcoming slots + `Capacity` line), `Food Waste Trend (%)` (`AreaChart` + `5% Target` line), `Smart No-Show Buffer` table/cards (up to 8 slots), `Actual vs Booked Turnout` (`BarChart` + `avg_no_show_pct` + `waste_by_meal_type`), `Student Meal Satisfaction (Verified Only)` (low-rated `< 3.5★` dishes with `Suggest Poll →`), `Top Most-Skipped Meals` (`Run Poll →`), and `Log Post-Meal Waste` form (`cooked_kg`, `leftover_kg`, live waste % badge, quick note chips, `POST /api/manager/waste`).
- **Bugs / Simulated Details:** `appliedBuffers` (`"Apply to Prep"`) is **client-side React `Set` state only** — does not persist or modify Prep Board counts; mobile button omits toast. `Refresh` and `handleLogWaste` omit `force=true`. Weekend breakfast cutoff end time is hardcoded `09:30` instead of `10:00`. Client does not block `leftover_kg > cooked_kg` or `cooked_kg === 0`.

#### F36 — Menu Schedule, Preset Switcher & Link to Dish Poll
- **Role / Location:** `manager` · `/menu` ([MenuManagerPage.jsx](frontend/src/pages/MenuManagerPage.jsx)).
- **Behavior:** Preset switcher (`Regular Weekly`, `Exam Week`, `Festive / Campus Special`, `Holiday` × `1 Day` or `Full Week` via `POST /api/manager/meals/apply-preset`), collapsible `Add Meal` form (auto-fills slot defaults in `+05:30` IST), day filter chips, per-day inline mode switcher (`Promise.all(updateMeal)`), meal cards with `Link to Dish Poll` modal (`4h Nightly` / `24h Flex` / `48h Flex`, `auto_apply_winner`, option inputs).
- **Bugs / Gaps:** Poll modal label says `"Options (2–4)"` but renders 3 fixed inputs. `"Manage Poll Slot"` opens the same creator modal (`POST /api/manager/polls`) rather than editing the existing poll. `updateMeal({ is_poll_slot: true })` runs before `createPoll` (leaves stale flag if poll creation fails). No UI to edit `menu_items`/prices or delete a meal. Fallback lookup uses index `[2]` (`snacks`) instead of `[1]` (`lunch`).

#### F37 — Accounts & Provisioning (CRUD + CSV Bulk Import)
- **Role / Location:** `manager` · `/users` ([ManagerUsersPage.jsx](frontend/src/pages/ManagerUsersPage.jsx), [ManageUserModals.jsx](frontend/src/components/ManageUserModals.jsx), [ImportCsvModal.jsx](frontend/src/components/ImportCsvModal.jsx)).
- **Behavior:** Role filter pills (`All`, `Hostel Students`, `Day Scholars`, `Managers` — omits `Dean` pill, shown under `All`), search, create form (`student` / `day_scholar`, opening balance for Day Scholar, password copy banner), edit modal (read-only ID, role switch, status `Active`/`Frozen`, block/room toggle, diet prefs), password reset modal (6+ chars, max 72 UTF-8 bytes, sets `must_change_password = true`, revokes active JWTs), optimistic `Freeze`/`Unfreeze`, delete modal (blocks deletion if wallet/canteen balance `> ₹0`), and CSV Import modal (sample template download `student_id,name,role,phone,initial_password`, paste or file upload, row-level created vs skipped report).
- **Bugs / Gaps:** `"Delete Account"` overflow menu and `"Reset Pending"` badge only appear on `xl:` desktop table (hidden below `xl`). Desktop menu lacks outside-click/Escape dismiss. Create form lacks the 72-byte UTF-8 check present in reset modal. `createdCredentials.isReset` flag isn't reflected in banner text. Backend `provision_student_account` and `import_users_csv` do not write `admin_audit_logs` rows (unlike edit/freeze/reset/delete).

#### F38 — Ingredient Inventory & Stock Transaction Ledger
- **Role / Location:** `manager` · `/inventory` (`Stock & Ledger` tab, [InventoryPage.jsx](frontend/src/pages/InventoryPage.jsx)).
- **Behavior:** Load 10 Odisha starter pantry definitions (`POST /api/manager/inventory/seed-starter`, initialized at `0` stock), add new ingredient, record stock movements (`purchase` `+`, `consumption` `-`, `wastage` `-`, `adjustment` `+/-`, negative stock rejected `400`), status badges (`Expired`, `Expiring Soon <=3d`, `Low Stock`, `OK`), and recent history (limit 25).
- **Gaps:** `newIng.per_plate_qty` has no UI input field in the Add form; no Edit/Delete ingredient UI despite `PATCH /api/manager/inventory/{id}` existing in backend/API client. Changing procurement horizon re-fetches all 5 inventory endpoints.

#### F39 — Smart Procurement Suggestions
- **Role / Location:** `manager` · `/inventory` (`Smart Procurement` tab, [InventoryPage.jsx](frontend/src/pages/InventoryPage.jsx)).
- **Behavior:** Horizon switcher (`1d`, `3d`, `7d`) → `GET /api/manager/procurement/suggestions?days=N` → displays WMA forecasted plate total × editable `per_plate_qty` minus `current_stock`, `estimated_shortage`, `suggested_purchase_qty`, `estimated_cost_paise`, and amber disclaimer (`is_estimate: true`).

#### F40 — Food Safety Hygiene Checklist & Allergen Matrix
- **Role / Location:** `manager` · `/inventory` (`Food Safety & Allergens` tab, [InventoryPage.jsx](frontend/src/pages/InventoryPage.jsx)); allergen API also accessible to `student`.
- **Behavior:** Daily 8-point hygiene checklist (`kitchen_clean`, `water_tested`, `utensils_sanitized`, `staff_gloves_caps`, `storage_temp_ok`, `pest_control_ok`, `waste_segregated`, `allergen_checked`), shift, inspector name, storage temp (°C), prep completion time, notes (`passed` if all 8 checked else `attention_needed`). History list (last 40). Weekly Allergen Matrix (`GET /api/menu/allergens`) displays conservative keyword-derived `Peanut`, `Dairy`, `Gluten`, `Egg`, `Soy` badges per Regular Weekly slot plus cross-contamination note.
- **UX Risk:** All 8 checkboxes default to `true`, risking accidental pass logging without explicit inspection.

---

### 2.6 Kitchen Staff Note (Role Consolidation)
There is **no separate `kitchen_staff` role** in `VALID_ROLES` (`('student', 'day_scholar', 'manager', 'dean')`). All kitchen-floor operations — Prep Board, QR Counter Scanner, Donate Food / Surplus Alerts, Waste Logging, Ingredient Inventory, Procurement, and Hygiene Checklists — are executed under the **`manager`** role.

---

### 2.7 Dean / Principal / Warden Features (`dean`)
There is **no separate `warden` account role** in the database (`dean` serves institutional leadership; Chief Warden contact details live in `escalation_settings`).

#### F41 — Dean / Principal Executive Dashboard (Non-PII)
- **Role / Location:** `dean` (default landing route) and `manager` · `/executive` ([ExecutiveDashboardPage.jsx](frontend/src/pages/ExecutiveDashboardPage.jsx)).
- **Behavior:** Sub-tabs `Overview`, `Impact Calculator`, `Before & After`, `Audit Log`. `Overview` supports `Daily` (1d), `Weekly` (7d), and `Monthly` (30d) filters showing 4 KPIs (`Students HS/DS`, `Participation`, `Waste Avoided (est.)`, `Meal Satisfaction`), 3 operational tiles (`Grievances & SLA`, `Food Donations`, `Kitchen Hygiene & Stock`), anonymized `Student Engagement` `BarChart` (calm empty state when all 0), `Hostel Block Comparison` table (single-mess safe), and amber `Annual Projected Savings (est.)` strip. `Executive PDF` triggers `executive_summary` download (`deanOnly={isDean}`).
- **Privacy Guarantee:** Backend strictly excludes student names, emails, IDs, phones, room numbers, complaint text, and medical notes (`is_privacy_filtered: true`).

#### F42 — Food Waste Impact Calculator
- **Role / Location:** `dean`, `manager` · `/executive` (`Impact Calculator` tab, [ImpactCalculatorSection.jsx](frontend/src/components/ImpactCalculatorSection.jsx)).
- **Behavior:** 100% client-side interactive simulation (zero DB reads/writes) with 8 sliders (`population`, `mealCost`, `participationPct`, `optOutPct`, `noShowPct`, `operationalDays`, `plateWeightKg`, `unclaimedWasteKg`), `mealsPerDay` fixed at `4`, `Reset Defaults`, KPI outputs, Recharts `Before vs After Estimate (kg)` chart, and explicit methodology disclaimers. *(See Section 9.4 for exact formulas and a minor internal consistency discrepancy.)*

#### F43 — Before-and-After Comparison Module
- **Role / Location:** `dean`, `manager` · `/executive` (`Before & After` tab, [BeforeAfterSection.jsx](frontend/src/components/BeforeAfterSection.jsx)).
- **Behavior:** Static 8-row comparison table (mobile cards below `md`) contrasting Traditional Manual Mess vs PlateWise across Attendance, Cooking Estimates, Opt-Outs, Wallet Accounting, Grievance Handling, Dining Verification, Surplus Food, and Reporting. Explicitly marked *Illustrative capability comparison — no guaranteed ROI claimed*.

#### F44 — Interactive 7-Step Product Walkthrough Modal
- **Role / Location:** `dean`, `manager` · `Walkthrough` button on `/executive` ([WalkthroughModal.jsx](frontend/src/components/WalkthroughModal.jsx)).
- **Behavior:** Static step-by-step guided tour (3 Student steps → 3 Manager steps → 1 Dean step) referencing synthetic ID `HS-DEMO-01`. Managers get jump buttons to `/prep`, `/scanner`, and `/analytics` (omitted for `dean`).
- **A11y Bug:** Progress bar `<button>` elements sit inside an `aria-hidden="true"` container.

#### F45 — Append-Only Admin Audit Log Viewer
- **Role / Location:** `dean`, `manager` · `/executive` (`Audit Log` tab, `GET /api/executive/audit-logs?limit=40`).
- **Behavior:** Lists latest 40 immutable `admin_audit_logs` rows (`action`, `summary`, `actor_label`, `created_at`). No search, filter, or pagination; ignores `range` selector; silently falls back to `[]` on error.

#### F46 — PDF Report Exports (4 A4 Report Types)
- **Role / Location:** `manager` (all 4 types), `dean` (`executive_summary` only) · [ExportPdfModal.jsx](frontend/src/components/ExportPdfModal.jsx).
- **Details:** See [Section 13](#13-reports-and-exports).

#### F47 — Fresh-Start Reset & Demo Seed CLI
- **Role / Location:** Operator CLI · [scripts/reset_demo.py](scripts/reset_demo.py).
- **Behavior:** Safe dry-run by default; requires `--yes` to execute. Never runs automatically on server startup. Truncates all tables and resets ID sequences to `1` (`TRUNCATE ... RESTART IDENTITY CASCADE` on Postgres; `DELETE` + `sqlite_sequence` clear on SQLite). Supports legacy `users.is_demo` column if present. Seeds 1 `escalation_settings` singleton (demo placeholders), 3 accounts (`HS-DEMO-01`, `DS-DEMO-01`, `MGR-DEMO-01` — passwords configurable via env vars), 1 opening `credit_ledger` entry (`50000` paise for `HS-DEMO-01`), and 28 Odisha Regular Menu slots. Verifies exact clean counts via assertions before exiting.

---

## 3. System Architecture

### 3.1 High-Level Deployment & Component Architecture

```mermaid
flowchart LR
    Browser["Desktop & Mobile Browsers (HTTPS)"] --> Edge["Vercel Services Edge (Region: sin1)"]
    Edge -->|"SPA Routes (/(.*))"| FE["React 19 + Vite 6 + Tailwind CSS v4 (frontend/dist)"]
    Edge -->|"/api/* & /health"| BE["FastAPI Application (app.main:app, 10 Routers, 15 Services)"]
    BE --> ORM["SQLAlchemy 2 + psycopg v3 (PgBouncer safe)"]
    ORM --> DB[("Neon PostgreSQL (30 Tables, ACID Locks)")]
    BE --> PDF["Pure-Python PDF 1.4 Generator"]
    FE -.->|"Click-to-Share / External"| EXT["tel: / sms: / mailto: / wa.me / food.odisha.gov.in"]
```

- **Local Development:** Vite dev server (`:5173`) proxies `/api` and `/health` to Uvicorn (`http://127.0.0.1:8000`) per [frontend/vite.config.js](frontend/vite.config.js), running against SQLite (`sqlite:///./platewise.db`) with `PRAGMA foreign_keys=ON`, `busy_timeout=30000`, `WAL` journal mode, and `BEGIN IMMEDIATE` write locks.
- **Production Deployment (`vercel.json`):** Single Vercel Services project (`sin1`) bundling:
  - `frontend` service: Vite build (`npm run build` → `dist`), immutable 1-year `Cache-Control` on `/assets/*`, SPA fallback rewrite to `/index.html`.
  - `backend` service: `app.main:app` excluding tests, `.venv`, local `.db` files, and `__pycache__`. Pool tuned for serverless when `VERCEL` env var is set (`pool_size=3`, `max_overflow=2`, `pool_recycle=180`, `prepare_threshold=None` for PgBouncer transaction pooling).
- **Maintenance Execution:** On non-serverless hosts (`not os.getenv("VERCEL")`), FastAPI's `lifespan` spawns a 30-second `_background_maintenance_loop()` calling `auto_finalize_expired_polls` and `auto_escalate_overdue_complaints`. On Vercel serverless, both routines execute lazily **on read/access** with a 15-second in-process TTL guard.

### 3.2 Frontend Architecture
- **Entry & Provider Tree:** `main.jsx` → `StrictMode` → `AuthProvider` (`localStorage['platewise_session_v1']`) → `ToastProvider` → `App.jsx` → `ErrorBoundary` → `Suspense` → lazy page component.
- **Code Splitting & Prefetching:** `vite.config.js` splits heavy vendors (`vendor-react`, `vendor-charts` ~407 KB, `vendor-scanner` ~376 KB, `vendor-qr` ~16.7 KB). `routePrefetch.js` lazily loads route chunks on idle (`300ms` core, `2200ms` deferred for manager `analytics`, `executive`, `scanner`) and on sidebar hover/focus/touchStart.
- **Client Cache (`cache.js`):** Token-scoped in-memory `Map` SWR store (`GC_TIME_MS = 15m`, max 120 entries) with inflight promise deduplication and mutation version guards:
  - `NOTIFICATIONS`: `15s` · `OPS`: `30s` · `ANALYTICS`: `60s` · `MENU`: `5m` · `STATIC`: `30m`.
- **Clock Synchronization:** Server UTC (`GET /api/time`, plus `server_now` fields on poll/pass payloads) offsets the browser's 1-second countdown ticker; PostgreSQL `NOW()` is cached for 60s server-side to avoid per-GET round-trips while keeping write-path cutoffs authoritative.

### 3.3 Backend Architecture (`backend/app/`)
- **Entrypoint:** [main.py](backend/app/main.py) initializes DB idempotently (`init_db()`), attaches CORS middleware (`CORS_ORIGINS`), mounts 10 routers (`auth`, `canteen`, `student`, `manager`, `community`, `complaints`, `welfare`, `topups`, `rescue`, `institutional`), and exposes `/health`.
- **Layered Separation:**
  - **Routers (10 modules + `/health` = 105 endpoints):** Parse Pydantic v2 schemas, enforce FastAPI `Depends(...)` role checks, translate domain exceptions into HTTP status codes (`400`, `401`, `402`, `403`, `404`, `409`, `429`).
  - **Services (15 modules):** Domain logic, row locking (`acquire_user_write_lock`), append-only ledgers, audit trail, WMA forecasting, QR/HMAC verification, poll lifecycle, 7-day SLA escalation, PDF rendering, and institutional analytics.
  - **Reference Data:** [schedules.py](backend/app/schedules.py) (fixed `IST = UTC+05:30` windows, cutoffs, pricing) and [menu_presets.py](backend/app/menu_presets.py) (Mon–Sun Regular, Exam Week, Festive/Campus Special menus).

### 3.4 Database Architecture & Migration Strategy
- Single declarative `Base` in [models.py](backend/app/models.py) defining **27 tables** with strict `CHECK`, `UNIQUE`, and `FOREIGN KEY` constraints (`ON DELETE CASCADE` / `SET NULL`).
- `UTCDateTime` `TypeDecorator` guarantees timezone-aware UTC readbacks on both PostgreSQL (`TIMESTAMPTZ`) and SQLite (strips tzinfo on disk).
- **Idempotent Auto-Migration (`init_db()` in `database.py`):** Runs a single lightweight `_schema_is_current()` probe first; if missing tables/columns/indexes are detected, executes `Base.metadata.create_all()`, `_ensure_compat_columns()` (including dropping/re-adding `ck_meals_day_tag` and `ck_users_role` on Postgres), and `_ensure_perf_indexes()`. There is no Alembic migration directory.

### 3.5 Authentication & Token Flow

```mermaid
sequenceDiagram
    participant U as Browser (React)
    participant API as FastAPI (/api/auth/login)
    participant RL as In-Memory Limiter
    participant DB as PostgreSQL / SQLite

    U->>API: POST /api/auth/login {identifier, password, expected_role}
    API->>RL: check_login_rate_limit(ip:identifier)
    alt >= 10 failures in 60s
        RL-->>API: HTTP 429 + Retry-After
    end
    API->>DB: SELECT User WHERE lower(email)=id OR lower(student_id)=id
    API->>API: bcrypt.checkpw(password, password_hash)
    alt Invalid
        API->>RL: record_login_failure()
        API-->>U: HTTP 401 Invalid ID/email or password
    end
    API->>RL: clear_login_failures()
    API->>API: Verify user.role == expected_role (else HTTP 403)
    API-->>U: HTTP 200 {access_token (HS256, typ="access", tv=token_version), user}
    U->>U: Persist localStorage['platewise_session_v1'] & clearAllCache()
```

### 3.6 API Communication & Error Handling
- All API calls route through `apiRequest` in [api.js](frontend/src/api.js) attaching `Authorization: Bearer <token>`, `AbortController` timeout (`15s` default, `30s` PDF export), normalizing errors to `ApiError(message, status, payload)` (`408` timeout, `0` network unreachable), and invoking the global `401` logout handler when an authenticated request fails authorization.

---

## 4. Role-Based Access Control (RBAC)

PlateWise defines exactly **4 roles** in `users.role` (`CHECK ck_users_role`): `student`, `day_scholar`, `manager`, and `dean`. Public self-registration is disabled (`POST /api/auth/register` → `403`).

### 4.1 Complete Route & Capability Permission Matrix

| Capability / Route / Resource | Public | `student` | `day_scholar` | `manager` | `dean` | Backend Guard |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `/health`, `/api/time`, `/api/schedules/standard` | Allow | Allow | Allow | Allow | Allow | None (Public) |
| `/api/welfare/charter`, `/api/welfare/medical-guide` | Allow | Allow | Allow | Allow | Allow | None (Public) |
| `POST /api/auth/login` | Allow | Allow | Allow | Allow | Allow | Rate-limited (`429`) |
| `POST /api/auth/register` | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) | Disabled |
| `/api/auth/me`, `change-password`, `logout-all`, `/api/notifications*` | Deny (`401`) | Own only | Own only | Own only | Own only | `get_current_user` |
| `/meals` — upcoming meals, eat/skip, bulk skip | Deny | Allow | Deny (`403`) | Deny (`403`) | Deny (`403`) | `require_student` |
| `/weekly-menu` (`GET /api/menu/weekly`) & `GET /api/menu/allergens` | Deny | Allow | Deny (`403`) | Allow | Deny (`403`) | `require_hostel_or_manager` |
| `/wallet`, `credit_ledger`, Guest Passes (`GP-...`) | Deny | Own only | Deny (`403`) | Deny (`403`) | Deny (`403`) | `require_student` |
| Meal Transfers (`MT-...`) & No-Show Stats | Deny | Own only | Deny (`403`) | Deny (`403`) | Deny (`403`) | `require_student` |
| Meal Ratings — Submit (`POST /api/meals/{id}/rating`) & Mine | Deny | Checked-in only | Deny (`403`) | Deny (`403`) | Deny (`403`) | `require_student` |
| Meal Ratings — Anonymous Summary (`GET /api/manager/ratings/summary`) | Deny | Deny (`403`) | Deny (`403`) | Allow | Read-only | `require_manager_or_dean` |
| `GET /api/wallet/topups` | Deny | Own only | Own only | All | Own (`[]`) | `get_current_user` |
| `POST /api/wallet/topups` & `cancel` | Deny | Own only | Own only | Deny (`403`) | Deny (`403`) | Role check in route |
| `POST /api/manager/wallet/topups/{id}/review` | Deny | Deny (`403`) | Deny (`403`) | Allow | Deny (`403`) | `require_manager` |
| `/polls` — View (`GET /api/polls`) | Deny | Allow | Deny (`403`) | Allow | Deny (`403`) | `require_hostel_or_manager` |
| `/polls` — Vote (`POST /api/polls/{id}/vote`) | Deny | Eating only | Deny (`403`) | Deny (`403`) | Deny (`403`) | `require_student` |
| `/polls` — Create / Edit / Close / Apply / Delete | Deny | Deny (`403`) | Deny (`403`) | Allow | Deny (`403`) | `require_manager` |
| `/requests` — View Special Requests | Deny | Own only | Deny (`403`) | All | Deny (`403`) | `require_hostel_or_manager` |
| `/requests` — Create / Pay / Cancel | Deny | Own only | Deny (`403`) | Deny (`403`) | Deny (`403`) | `require_student` |
| `/requests` — Decide / Fulfill / Refund | Deny | Deny (`403`) | Deny (`403`) | Allow | Deny (`403`) | `require_manager` |
| `/complaints` — View Complaints & Contacts | Deny | Own only | Deny (`403`) | All | Deny (`403`) | `require_hostel_or_manager` |
| `/complaints` — File / Escalate / Resolve (Student-owned) | Deny | Own only | Deny (`403`) | Deny (`403`) | Deny (`403`) | `require_student` |
| `/complaints` — Respond (`in_review`/`action_taken`) & Edit Contacts | Deny | Deny (`403`) | Deny (`403`) | Allow (no `resolve`) | Deny (`403`) | `require_manager` |
| Care Requests — View / Submit / Resolve | Deny | Own / Submit | Deny (`403`) | All / Resolve | Deny (`403`) | `require_hostel_or_manager` / `student` / `manager` |
| `/pass`, `/share`, `/transactions` (`canteen_pass`, `shares`, `freeze`, `rotate-qr`) | Deny | Deny (`403`) | Own only | Deny (`403`) | Deny (`403`) | `require_day_scholar` |
| `POST /api/canteen/topup` (Legacy Direct Self-Topup) | Deny | Deny (`403`) | `403` on `VERCEL` | Deny (`403`) | Deny (`403`) | `require_day_scholar` + env flag |
| `/prep`, `/scanner`, `/analytics`, `/menu`, `/users`, `/inventory` | Deny | Deny (`403`) | Deny (`403`) | Allow | Deny (`403`) | `require_manager` |
| Surplus Alerts, Waste Log, Check-in Verify, Emergency Walk-in, Canteen Redeem | Deny | Deny (`403`) | Deny (`403`) | Allow | Deny (`403`) | `require_manager` |
| `GET /api/manager/audit-logs` | Deny | Deny (`403`) | Deny (`403`) | Allow | Deny (`403`) | `require_manager` |
| `/executive` (`overview`, `audit-logs`, non-PII) | Deny | Deny (`403`) | Deny (`403`) | Allow | Read-only | `require_manager_or_dean` |
| `GET /api/manager/reports/export-pdf` | Deny | Deny (`403`) | Deny (`403`) | All 4 types | `executive_summary` only | `require_manager_or_dean` + role check |

### 4.2 Frontend Route Guards & Aliases
`useAppRoute.js` enforces immediate client-side redirects with zero flash of protected UI:
- **`student`:** Allowed tabs `meals`, `weekly-menu`, `polls`, `requests`, `complaints`, `qr`, `wallet`. Aliases: `/hostel`, `/hostel-student`, `/student`, `/home` → `/meals`. Cross-role paths (`/admin`, `/manager`, `/prep`, `/scanner`, `/analytics`, `/menu`, `/users`, `/inventory`, `/executive`, `/dean`, `/principal`, `/pass`, `/share`, `/transactions`, etc.) redirect to `/meals`.
- **`day_scholar`:** Allowed tabs `pass`, `share`, `transactions`. Aliases: `/day-scholar`, `/dayscholar`, `/canteen`, `/home` → `/pass`.
- **`manager`:** Allowed tabs `prep`, `scanner`, `polls`, `requests`, `complaints`, `analytics`, `executive`, `inventory`, `menu`, `users`. Aliases: `/admin`, `/manager`, `/dashboard`, `/home` → `/prep`; `/dean` → `/executive`.
- **`dean`:** Allowed tab `executive` only. Aliases: `/dean`, `/principal`, `/overview`, `/home` → `/executive`.

---

## 5. Complete User Workflows

### 5.1 Meal Opt-Out, Wallet Credit & Reversal (`student`)

```mermaid
stateDiagram-v2
    [*] --> Eating: Default (no row required)
    Eating --> Skipped: Toggle Skip before cutoff (+₹30/45/20/45)
    Skipped --> Eating: Toggle Eating before cutoff (-exact net credit)
    Eating --> LockedEating: UTC_NOW >= cutoff_at
    Skipped --> LockedSkipped: UTC_NOW >= cutoff_at
    LockedEating --> Transferred: Create MT-... before ends_at
    LockedEating --> CheckedIn: Scan QR / PM-... / Student ID
    Transferred --> LockedEating: Cancel MT-... before ends_at
    Transferred --> CheckedIn: Recipient scans MT-...
```

1. Student views open meals (`Today + 3 days`) on `/meals` (default `Eating`).
2. Before `cutoff_at` (`IST` server clock), student toggles `Skip`, optionally picks a reason (`unwell_sick` alerts managers), and confirms.
3. Backend locks user row, appends `opt_out_credit` to `credit_ledger` (`previous_balance_paise` → `new_balance_paise`), updates `meal_preferences`, deletes any open poll votes for that meal, and marks cutoff/nudge alerts read.
4. Switching back to `Eating` before cutoff sums held credits (`opt_out_credit + opt_in_reversal + walkin_penalty`), verifies `balance >= reversal`, and appends an exact negative `opt_in_reversal` entry (fails `400` if credits were already spent).
5. **Bulk Skip:** `BulkSkipModal` skips a range of open meals in one atomic transaction (`POST /api/meals/bulk-skip`), excluding already-skipped or checked-in slots.

### 5.2 Counter QR Generation & Scanning (`student` / `day_scholar` + `manager`)
1. **Generation:** Student opens `/qr` (or `MealQrModal`) displaying `PM-<uid>-<hmac6>` (compact fallback) or signed `meal_qr` JWT (48h expiry). Day Scholar opens `/pass` displaying `CP-<uid>-<hmac6>` or signed `canteen_qr` JWT bound to `canteen_qr_version`.
2. **Scanning:** Manager selects `Hostel QR` (picks meal slot) or `Canteen Pass` (picks/enters ₹ amount) on `/scanner`. Camera runs continuously (`BarcodeDetector` → `html5-qrcode` fallback), with 3s duplicate cooldown, 1.5s status overlay, audio beep, and haptic buzz. Gallery upload and manual Pass Code drawer provide backup paths.
3. **Verification:**
   - Hostel meal QR checks `users.canteen_frozen`, existing `MealCheckin` (`DUPLICATE_SCAN`), `MealPreference.status == 'skipped'` (`OPTED_OUT_BLOCK`, offering optional `Emergency Walk-In` debit), and outgoing `MealTransfer` (`OPTED_OUT_BLOCK`).
   - Guest (`GP-...`) and Transfer (`MT-...`) lock the target row (sender's user row locked first for `MT-...` to prevent student+transfer double-eat deadlocks/races).
   - Valid scans insert `meal_checkins` atomically (unique constraints prevent double insertion).

### 5.3 Meal Transfers (`student`)
1. Cutoff passes (`cutoff_at <= now < ends_at`) and student is marked `Eating` (not checked in, no active transfer).
2. Student clicks `Transfer` → enters classmate email → picks purpose & optional note → submits `POST /api/transfers`.
3. Backend creates `MT-<24-hex>` transfer (`status='active'`) with **zero wallet delta** and notifies recipient.
4. Recipient shows `MT-...` QR from `/qr`; sender's own QR is blocked (`OPTED_OUT_BLOCK`). Sender can cancel before `ends_at`.

### 5.4 Guest Passes (`student` → `manager`)
1. Student opens `Issue Guest Pass` on `/wallet` → selects 1 of 4 slots (`Breakfast ₹45`, `Lunch ₹60`, `Snacks ₹30`, `Dinner ₹60`), `From → To` dates (max 7 days; auto-bumps past ended today slot), quantity (`1–3`), and guest name.
2. `POST /api/guest-passes/range` validates cutoff and total balance, creates `GP-<token>` rows, and appends `guest_pass_debit` entries atomically.
3. Cancellation before `cutoff_at` (`POST /api/guest-passes/{id}/cancel`) sets `status='cancelled'` and appends exact `guest_pass_refund`. Counter scan marks `status='used'` + `meal_checkins` (`checkin_type='guest'`).

### 5.5 Day Scholar Canteen Payments, Shared Passes & Top-Ups
1. **Top-Up (Verified Flow):** Day Scholar (or Hostel Student) submits `₹10–₹5,000` with UPI UTR / Cash slip / Bank ref → `wallet_topups` (`pending`). Manager verifies under `/requests?section=topups` (`POST /api/manager/wallet/topups/{id}/review`) → atomically credits `canteen_balance_paise` + `canteen_transactions` (or `credit_ledger` for Hostel Student), writes `admin_audit_logs`, and notifies student.
2. **Direct Canteen Scan:** Manager deducts `₹20`/`₹40`/`₹60`/`₹100` or custom amount (`₹1–₹5,000`) via `POST /api/manager/canteen/redeem`. Low balance (`< ₹50`) triggers a `canteen_low_balance` notification.
3. **Shared Pass (`CS-...`):** Day Scholar sets cap (`<= balance`), expiry (`30m`/`1h`/`4h`/`24h`), and single-use/multi-use → shares code/QR → manager redeems against remaining cap under `(owner → shared_pass)` lock → owner receives instant alert and can `Revoke` anytime before use/expiry.
4. **Freeze / Rotate QR:** Freezes block all scans including active shared passes; rotating increments `canteen_qr_version` to invalidate screenshots and old `CP-` codes immediately.

### 5.6 Dish Choice Polls (Nightly & Flex Slots)
1. Manager creates a poll from `/polls` or `/menu` (`Link to Dish Poll`), choosing nightly `6:00 PM – 10:00 PM IST` (for tomorrow) or `24h`/`48h` Flex Slot (up to +7d) / `weekly_swap`, with `auto_apply_winner` toggle and 2–6 options (optional `diet_tag`).
2. Eligible `Eating` students vote (optimistic UI; changeable while open). Skipping the meal deletes the vote automatically.
3. After `closes_at`, `auto_finalize_expired_polls` closes clear leaders (updating `meals.menu_items` only if `auto_apply_winner=True`). Ties pause for manager tie-break (`poll_tie_needs_review`); zero-vote polls wait for manual default fallback. Managers can also manually `Close Now` (`closed_early`), `Apply Winner to Menu`, `Edit` (options locked once votes > 0), or `Delete`.

### 5.7 Special Meal Requests (Quote-then-Pay)

```mermaid
flowchart LR
    P["pending_approval"] -->|Manager Accept + Price| A["awaiting_payment"]
    P -->|Manager Decline + Reason| R["rejected"]
    A -->|Student Cancel| C["cancelled"]
    A -->|Student Pay Wallet| PD["paid (debit)"]
    PD --> PR["preparing"] --> D["prepared"]
    PD -->|Not Prepared + Reason| RF["refunded (exact refund)"]
    PR -->|Not Prepared + Reason| RF
```

### 5.8 Complaints, Missed-Meal Care & 7-Day Escalation
1. Student files a complaint (`open`); manager responds with `in_review` or `action_taken` (**never** `resolved`).
2. If unresolved past **7 days (`168h`)**, `auto_escalate_overdue_complaints` shifts status to `escalated_overdue`, logs `complaint_escalation_logs` (`auto_7day_sla`), notifies both sides, and pins ticket to the top of the manager queue.
3. Student may escalate manually to **Chief Warden** (`escalated_warden`, `tel:`/`mailto:`) or **FS&CW Odisha** (`escalated_fscw`, internal log + copy summary + external link).
4. Student confirms resolution (`Confirm & Resolve` with optional `1–5★` `resolution_rating`) or reopens via `Not Resolved / Follow Up`.
5. Separately under `Missed Meal & Care`, students submit backup-meal, shortage-compensation, or sick-care/infirmary referrals; managers arrange care or credit `missed_meal_compensation` (max 1 per student per meal).

### 5.9 Kitchen Preparation, Surplus Rescue & Food Donation
1. Manager opens `/prep` to inspect Today's 4 slots (`Confirmed Eating`, `Pending`, `Skipped`, `Guest Passes`, live `dietary_counts`, formula note) and chases unresponsive students via `Message` / `Call` / `Message All Pending` (30m cooldown) or verbal quick-mark.
2. Once `selectedMeal.starts_at` arrives, Surplus Pool unlocks showing `unclaimedPrepared`. Manager posts a `surplus_alerts` entry directly or via `Donate Food` (multi-select recipients, food type, pickup spot/deadline, safety verification checkbox), progressing `alerted → claimed → distributed` and sharing via WhatsApp/SMS links.

### 5.10 Ingredient Inventory, Procurement & Food Safety
1. Manager loads the 10 Odisha starter items (`stock = 0`) or adds custom ingredients on `/inventory`.
2. Records purchases (`+`), consumption (`-`), wastage (`-`), and adjustments (`+/-`) via `POST /api/manager/inventory/{id}/tx` (overdraw rejected `400`).
3. Low-stock and expiring (`<= 3d`) items automatically trigger daily manager notifications on `GET /api/notifications`.
4. `Smart Procurement` combines upcoming `1d`/`3d`/`7d` WMA forecasted plate totals × `per_plate_qty` minus `current_stock` to estimate shortages and approximate purchase costs (labelled estimates).
5. `Food Safety & Allergens` logs daily 8-point shift inspections (`passed` vs `attention_needed`) and shows the weekly keyword-derived allergen matrix (`Peanut`, `Dairy`, `Gluten`, `Egg`, `Soy`).

### 5.11 Meal Ratings, Analytics, Dean View, Impact Calculator & PDF Exports
1. After counter QR check-in, students rate meals (`1–5★` + 6 categories + optional comment) via `RateMealModal`.
2. Anonymous aggregates feed `AnalyticsPage` (flagging `< 3.5★` dishes with `Suggest Poll →`) and `ExecutiveDashboardPage` (`Meal Satisfaction`).
3. Managers log post-meal `cooked_kg` and `leftover_kg` on `/analytics`, updating `Food Waste Trend (%)`, `Waste by Meal Type`, and `Actual vs Booked Turnout`.
4. Dean/Manager reviews `/executive` (`Daily`/`Weekly`/`Monthly` non-PII KPIs, engagement totals, block comparison, `Audit Log`), models institutional scenarios in `Impact Calculator`, compares workflows in `Before & After`, runs the 7-step `Walkthrough`, and downloads A4 PDF reports via `ExportPdfModal`.

### 5.12 Demo Reset & Walkthrough Workflow
Operator runs `backend\.venv\Scripts\python.exe scripts/reset_demo.py` (dry-run preview), then `--yes` against a target DB to wipe transactional data, reset sequences to `1`, preserve schema/presets/schedules, and seed the 3 clean accounts (`HS-DEMO-01`, `DS-DEMO-01`, `MGR-DEMO-01`) + 28 Odisha Regular Menu slots.

---

## 6. New Feature Documentation (Audit Enhancement Phase — v1.1 / v2.0)

| New Feature | Problem Solved | Users & Route | Processing / Business Rules | Dependencies |
| :--- | :--- | :--- | :--- | :--- |
| **Dean / Principal Executive Dashboard** | Leadership had no read-only, non-PII campus overview. | `dean`, `manager` · `/executive` | Aggregates role counts, served/skipped, waste logs, ratings, grievances, donations, inventory, hygiene, engagement, and block stats over `1d`/`7d`/`30d`. Zero emails/phones/names/rooms/medical notes returned. | `users`, `meals`, `meal_checkins`, `meal_preferences`, `waste_logs`, `meal_ratings`, `complaints`, `surplus_alerts`, `ingredients`, `hygiene_logs`, `meal_poll_votes`, `meal_transfers` |
| **Food Waste Impact Calculator** | Proposal reviewers could not test staffing/cost/opt-out assumptions transparently. | `dean`, `manager` · `/executive` (`Impact Calculator`) | Pure client-side simulation using 8 sliders (hardcoded `mealsPerDay=4`). Outputs clearly labelled *Estimates, not audited savings*. | None (standalone client math) |
| **Before-and-After Comparison** | No side-by-side summary of manual mess registers vs PlateWise. | `dean`, `manager` · `/executive` (`Before & After`) | Static 8-row illustrative table; zero fabricated ROI claims. | None |
| **Interactive 7-Step Walkthrough** | First-time reviewers needed a guided end-to-end story. | `dean`, `manager` · `WalkthroughModal` | Static 7-step sequence (Student → Manager → Dean) with role-aware jump buttons for managers. | `useAppRoute` navigation |
| **Student Meal Ratings** | No verified feedback loop linking food quality to Dish Polls. | `student` submit; `manager`/`dean` aggregate · `RateMealModal`, `/analytics`, `/executive` | Strictly gated behind verified `MealCheckin` (`403` otherwise); unique `(user_id, meal_id)` (`409` duplicate); overall `1–5★` + 6 optional categories; dishes `< 3.5★` flagged in `low_rated_dishes`. | `meal_checkins`, `meals`, `meal_ratings` |
| **Ingredient Inventory & Ledger** | Kitchen lacked stock, reorder, supplier, and expiry tracking. | `manager` · `/inventory` | 10 starter Odisha pantry definitions initialized at `0` stock; purchases add, consumption/wastage deduct, adjustments signed; negative stock rejected `400`; daily low-stock/expiring alerts via `GET /api/notifications`. | `ingredients`, `inventory_transactions`, `admin_audit_logs`, `notifications` |
| **Smart Procurement Suggestions** | Manual ordering ignored forecasted demand & current stock. | `manager` · `/inventory` (`Smart Procurement`) | Uses `forecast_upcoming_meals(days)` × editable `per_plate_qty` minus `current_stock`, plus counts paid/preparing special requests. Flagged `is_estimate: true`. | `forecast.py`, `ingredients`, `special_requests` |
| **Food Safety, Hygiene & Allergens** | No shift inspection log, handover check, or allergen warning aid. | `manager` log/view; `student` allergen API · `/inventory` | 8-point checklist (`passed` iff all 8 true, else `attention_needed`); `surplus_alerts` adds `food_safety_checked` & `handover_note`; allergens conservatively keyword-derived (`Peanut`, `Dairy`, `Gluten`, `Egg`, `Soy`) with cross-contamination notice. | `hygiene_logs`, `surplus_alerts`, `menu_presets.py`, `admin_audit_logs` |
| **Admin Audit Log** | Freeze, delete, reset, top-up review, stock, and hygiene actions lacked centralized auditability. | `manager`, `dean` · `/executive` (`Audit Log`) | Append-only `admin_audit_logs` table with ORM `before_update`/`before_delete` guards; records actor label, action, target type/ID, summary, UTC timestamp. *(Gap: user creation & CSV import not logged yet.)* | `admin_audit_logs`, `audit.py` |
| **Executive Summary PDF** | No non-PII management PDF export. | `manager`, `dean` · `ExportPdfModal` | Pure-Python PDF 1.4 report restricted to non-PII KPIs, waste, ratings, grievances, donations, inventory, and methodology disclosures. | `pdf_reports.py` |
| **Security Hardening (C1–C3)** | Brute-force login, direct prod self-topup, and stale JWTs after freeze/reset. | Global backend | Sliding-window login limiter (`10/60s` → `429`), `ALLOW_DIRECT_CANTEEN_TOPUP` (default `false` on `VERCEL` → `403`), `token_version` bump on freeze & password reset (`401`). | `auth.py`, `routers/auth.py`, `routers/canteen.py` |

---

## 7. Database Documentation (30 Tables)

All 30 tables are defined in [backend/app/models.py](backend/app/models.py) (including `dean_notification_preferences`, `issued_pass_codes`, and `monthly_bills`). Monetary amounts are stored exclusively as **integer paise** (`100` = `₹1.00`). Timestamps use `UTCDateTime` (`TIMESTAMPTZ` on PostgreSQL, UTC-normalized `DATETIME` on SQLite).

### 7.1 High-Level Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ meal_preferences : "sets"
    users ||--o{ credit_ledger : "owns immutable"
    users ||--o{ canteen_transactions : "owns immutable"
    users ||--o{ canteen_shared_passes : "creates"
    users ||--o{ guest_passes : "hosts"
    users ||--o{ meal_transfers : "sends/receives"
    users ||--o{ meal_checkins : "redeems"
    users ||--o{ meal_ratings : "submits"
    users ||--o{ complaints : "files"
    users ||--o{ missed_meal_care_requests : "submits"
    users ||--o{ special_requests : "requests"
    users ||--o{ wallet_topups : "requests"
    users ||--o{ notifications : "receives"
    users ||--o{ admin_audit_logs : "acts"
    meals ||--o{ meal_preferences : "has"
    meals ||--o{ guest_passes : "for"
    meals ||--o{ meal_transfers : "for"
    meals ||--o{ meal_checkins : "tracks"
    meals ||--o{ meal_ratings : "rated"
    meals ||--o{ surplus_alerts : "rescued"
    meals ||--o| waste_logs : "measured"
    meal_polls ||--o{ meal_poll_options : "contains"
    meal_polls ||--o{ meal_poll_votes : "collects"
    meal_poll_options ||--o{ meal_poll_votes : "receives"
    complaints ||--o{ complaint_escalation_logs : "audits"
    ingredients ||--o{ inventory_transactions : "moves"
    canteen_shared_passes ||--o{ canteen_transactions : "links"
```

### 7.2 Append-Only Ledger & Audit Immutability Guards
SQLAlchemy ORM `before_update` **and** `before_delete` event listeners raise `ImmutableLedgerError` on:
- **`credit_ledger`** (Hostel Student wallet — balance always computed live as `SUM(delta_paise)`)
- **`canteen_transactions`** (Day Scholar canteen ledger — synced atomically with `users.canteen_balance_paise`)
- **`admin_audit_logs`** (Administrative, financial, inventory, and hygiene audit trail)

*(Note: `inventory_transactions` has no ORM `before_update`/`before_delete` listener, though the API exposes no edit/delete routes. Account deletion uses SQL-level `DELETE FROM users` so database `ON DELETE CASCADE`/`SET NULL` executes without triggering ORM single-row listeners.)*

### 7.3 Complete Table Reference (Exact Introspected Schema)

#### 1. `users`
- **Purpose:** Core accounts, roles, hostel assignment, dietary preference, Day Scholar canteen balance/freeze/QR version, password reset flag, and JWT revocation counter.
- **Columns:** `id` `INTEGER` (PK, NOT NULL); `student_id` `VARCHAR(40)` (UNIQUE); `name` `VARCHAR(100)` (NOT NULL); `email` `VARCHAR(150)` (NOT NULL, UNIQUE); `password_hash` `TEXT` (NOT NULL); `role` `VARCHAR(20)` (NOT NULL); `hostel_block` `VARCHAR(30)`; `room_no` `VARCHAR(20)`; `phone` `VARCHAR(30)`; `diet_preference` `VARCHAR(20)`; `canteen_balance_paise` `INTEGER` (NOT NULL, default `0`); `canteen_frozen` `BOOLEAN` (NOT NULL, default `False`); `canteen_qr_version` `INTEGER` (NOT NULL, default `1`); `must_change_password` `BOOLEAN` (NOT NULL, default `False`); `token_version` `INTEGER` (NOT NULL, default `1`); `created_at` `DATETIME` (NOT NULL).
- **Constraints:** `ck_users_canteen_balance_nonneg` (`canteen_balance_paise >= 0`) · `ck_users_role` (`role IN ('student', 'day_scholar', 'manager', 'dean')`) · `ck_users_diet_pref` (`diet_preference IS NULL OR diet_preference IN ('veg', 'non_veg', 'eggetarian', 'jain')`).
- **Indexes:** `ix_users_email` (unique), `ix_users_student_id` (unique), `ix_users_role`.

#### 2. `escalation_settings`
- **Purpose:** Singleton (`id=1`) operational configuration: Chief Warden, Campus Emergency Doctor, Odisha FS&CW portal, mess name, default pickup gate, and alert toggle flags.
- **Columns:** `id` `INTEGER` (PK, default `1`); `chief_warden_name` `VARCHAR(120)` (NOT NULL); `chief_warden_phone` `VARCHAR(40)`; `chief_warden_email` `VARCHAR(150)`; `campus_doctor_name` `VARCHAR(120)` (NOT NULL); `campus_doctor_phone` `VARCHAR(40)`; `campus_doctor_email` `VARCHAR(150)`; `infirmary_location` `VARCHAR(160)`; `portal_name` `VARCHAR(200)` (NOT NULL); `portal_url` `VARCHAR(300)` (NOT NULL, default `https://food.odisha.gov.in`); `escalation_hours` `INTEGER` (NOT NULL, default `24`); `mess_name` `VARCHAR(120)` (NOT NULL, default `Main Hostel Mess`); `default_pickup_gate` `VARCHAR(160)` (NOT NULL, default `Dining Hall Gate 1`); `notify_7day_escalations` `BOOLEAN` (NOT NULL, default `True`); `notify_new_complaints` `BOOLEAN` (NOT NULL, default `True`); `notify_topup_requests` `BOOLEAN` (NOT NULL, default `True`); `updated_at` `DATETIME` (NOT NULL).
- **Constraints:** `ck_escalation_hours_positive` (`escalation_hours >= 1`).

#### 3. `meals`
- **Purpose:** Scheduled meal slots with UTC serving/cutoff windows, skip credit, guest price, menu mode tag, dietary options, allergen tags, and flex poll slot flag.
- **Columns:** `id` `INTEGER` (PK); `meal_date` `DATE` (NOT NULL); `meal_type` `VARCHAR(20)` (NOT NULL); `menu_items` `TEXT` (NOT NULL); `starts_at` `DATETIME` (NOT NULL); `ends_at` `DATETIME` (NOT NULL); `cutoff_at` `DATETIME` (NOT NULL); `credit_value_paise` `INTEGER` (NOT NULL); `guest_price_paise` `INTEGER` (NOT NULL); `day_tag` `VARCHAR(20)` (NOT NULL, default `normal`); `dietary_options` `VARCHAR(120)`; `allergens` `VARCHAR(120)`; `is_poll_slot` `BOOLEAN` (NOT NULL, default `False`).
- **Constraints:** `uq_meals_date_type` (`meal_date`, `meal_type`) · `ck_meals_credit_positive` (`> 0`) · `ck_meals_guest_price_positive` (`> 0`) · `ck_meals_day_tag` (`'normal'`, `'exam_week'`, `'festive_special'`, `'campus_special'`, `'holiday'`) · `ck_meals_type` (`'breakfast'`, `'lunch'`, `'snacks'`, `'dinner'`).
- **Indexes:** `ix_meals_meal_date`.

#### 4. `meal_preferences`
- **Purpose:** Explicit student Eat/Skip responses with optional skip reason/note. (Absent row defaults to `eating`.)
- **Columns:** `id` `INTEGER` (PK); `user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `meal_id` `INTEGER` (FK→`meals.id` CASCADE, NOT NULL); `status` `VARCHAR(20)` (NOT NULL); `skip_reason` `VARCHAR(30)`; `skip_note` `TEXT`; `updated_at` `DATETIME` (NOT NULL).
- **Constraints:** `uq_meal_preferences_user_meal` (`user_id`, `meal_id`) · `ck_meal_preferences_status` (`'eating'`, `'skipped'`) · `ck_meal_preferences_skip_reason` (NULL or `'going_home'`, `'eating_out'`, `'fasting'`, `'unwell_sick'`, `'exam_study'`, `'late_class_lab'`, `'menu_preference'`, `'other'`).
- **Indexes:** `ix_meal_preferences_meal_id`, `ix_meal_preferences_user_id`, `ix_meal_preferences_meal_status` (`meal_id`, `status`).

#### 5. `credit_ledger` *(Append-Only — ORM Guarded)*
- **Purpose:** Immutable Hostel Student wallet ledger; balance is strictly `SUM(delta_paise)`.
- **Columns:** `id` `INTEGER` (PK); `user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `meal_id` `INTEGER` (FK→`meals.id` SET NULL); `delta_paise` `INTEGER` (NOT NULL); `tx_type` `VARCHAR(30)` (NOT NULL); `note` `TEXT`; `actor_label` `VARCHAR(60)`; `previous_balance_paise` `INTEGER`; `new_balance_paise` `INTEGER`; `created_at` `DATETIME` (NOT NULL).
- **Constraints:** `ck_credit_ledger_nonzero_delta` (`delta_paise != 0`) · `ck_credit_ledger_tx_type` (`'opt_out_credit'`, `'opt_in_reversal'`, `'guest_pass_debit'`, `'guest_pass_refund'`, `'walkin_penalty'`, `'special_request_debit'`, `'special_request_refund'`, `'missed_meal_compensation'`, `'wallet_topup'`).
- **Indexes:** `ix_credit_ledger_user_id`, `ix_credit_ledger_meal_id`, `ix_credit_ledger_user_created` (`user_id`, `created_at`).

#### 6. `guest_passes`
- **Purpose:** Prepaid `GP-...` guest meal passes purchased from a Hostel Student's wallet.
- **Columns:** `id` `INTEGER` (PK); `host_user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `meal_id` `INTEGER` (FK→`meals.id` CASCADE, NOT NULL); `guest_name` `VARCHAR(100)` (NOT NULL); `pass_code` `VARCHAR(64)` (UNIQUE, NOT NULL); `status` `VARCHAR(20)` (NOT NULL, default `active`); `created_at` `DATETIME` (NOT NULL); `used_at` `DATETIME`.
- **Constraints:** `ck_guest_passes_status` (`'active'`, `'used'`, `'cancelled'`).
- **Indexes:** `ix_guest_passes_host_user_id`, `ix_guest_passes_meal_id`, `ix_guest_passes_pass_code` (unique).

#### 7. `meal_transfers`
- **Purpose:** Post-cutoff peer-to-peer `MT-...` meal pass transfers between Hostel Students (zero wallet impact).
- **Columns:** `id` `INTEGER` (PK); `meal_id` `INTEGER` (FK→`meals.id` CASCADE, NOT NULL); `from_user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `to_user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `transfer_code` `VARCHAR(64)` (UNIQUE, NOT NULL); `purpose` `VARCHAR(20)` (NOT NULL, default `friend_eating`); `note` `VARCHAR(200)`; `status` `VARCHAR(20)` (NOT NULL, default `active`); `created_at` `DATETIME` (NOT NULL); `used_at` `DATETIME`.
- **Constraints:** `ck_meal_transfers_purpose` (`'friend_eating'`, `'friend_guest'`) · `ck_meal_transfers_status` (`'active'`, `'used'`, `'cancelled'`).
- **Indexes:** `ix_meal_transfers_from_user_id`, `ix_meal_transfers_meal_id`, `ix_meal_transfers_to_user_id`, `ix_meal_transfers_transfer_code` (unique).

#### 8. `meal_checkins`
- **Purpose:** Counter redemption records guaranteeing single entry per student, guest pass, or transfer pass.
- **Columns:** `id` `INTEGER` (PK); `meal_id` `INTEGER` (FK→`meals.id` CASCADE, NOT NULL); `user_id` `INTEGER` (FK→`users.id` CASCADE); `guest_pass_id` `INTEGER` (FK→`guest_passes.id` CASCADE); `transfer_id` `INTEGER` (FK→`meal_transfers.id` CASCADE); `checkin_type` `VARCHAR(20)` (NOT NULL); `checked_in_at` `DATETIME` (NOT NULL).
- **Constraints:** `uq_meal_checkins_meal_user` (`meal_id`, `user_id`) · `uq_meal_checkins_guest_pass` (`guest_pass_id`) · `uq_meal_checkins_transfer` (`transfer_id`) · `ck_meal_checkins_type` (`'student'`, `'guest'`, `'emergency_walkin'`, `'transfer'`) · `ck_meal_checkins_subject` (mutually exclusive subject FK per `checkin_type`).
- **Indexes:** `ix_meal_checkins_meal_id`.

#### 9. `meal_confirmation_nudges`
- **Purpose:** Tracks message/call outreach logs to unresponsive students to enforce the 30-minute anti-spam cooldown.
- **Columns:** `id` `INTEGER` (PK); `meal_id` `INTEGER` (FK→`meals.id` CASCADE, NOT NULL); `user_id` `INTEGER` (FK→users.id CASCADE, NOT NULL); `channel` `VARCHAR(20)` (NOT NULL); `message_text` `TEXT` (NOT NULL); `sent_by` `INTEGER` (FK→`users.id` SET NULL); `created_at` `DATETIME` (NOT NULL).
- **Constraints:** `ck_meal_confirmation_nudges_channel` (`'message'`, `'call'`).
- **Indexes:** `ix_meal_confirmation_nudges_meal_id`, `ix_meal_confirmation_nudges_user_id`, `ix_meal_confirmation_nudges_meal_user_created` (`meal_id`, `user_id`, `created_at`).

#### 10. `surplus_alerts`
- **Purpose:** Last-minute food rescue and donation dispatch alerts with food-safety handover metadata.
- **Columns:** `id` `INTEGER` (PK); `meal_id` `INTEGER` (FK→`meals.id` CASCADE, NOT NULL); `created_by` `INTEGER` (FK→`users.id` SET NULL); `target_group` `VARCHAR(30)` (NOT NULL); `available_plates` `INTEGER` (NOT NULL); `contact_name` `VARCHAR(100)`; `contact_phone` `VARCHAR(30)`; `pickup_note` `TEXT`; `food_safety_checked` `BOOLEAN` (NOT NULL, default `False`); `handover_note` `TEXT`; `status` `VARCHAR(20)` (NOT NULL, default `alerted`); `created_at` `DATETIME` (NOT NULL); `updated_at` `DATETIME` (NOT NULL).
- **Constraints:** `ck_surplus_alerts_target` (`'staff_guards'`, `'ngo_volunteers'`, `'both'`) · `ck_surplus_alerts_status` (`'alerted'`, `'claimed'`, `'distributed'`, `'expired'`) · `ck_surplus_alerts_plates_pos` (`available_plates > 0`).
- **Indexes:** `ix_surplus_alerts_meal_id`.

#### 11. `waste_logs`
- **Purpose:** One-per-meal post-service cooked vs leftover weight log (`kg`).
- **Columns:** `id` `INTEGER` (PK); `meal_id` `INTEGER` (FK→`meals.id` CASCADE, UNIQUE, NOT NULL); `cooked_kg` `NUMERIC(6,2)` (NOT NULL); `leftover_kg` `NUMERIC(6,2)` (NOT NULL); `notes` `TEXT`; `logged_by` `INTEGER` (FK→`users.id` SET NULL); `created_at` `DATETIME` (NOT NULL).
- **Constraints:** `UNIQUE (meal_id)` · `ck_waste_logs_cooked_nonneg` (`>= 0`) · `ck_waste_logs_leftover_nonneg` (`>= 0`).
- **Indexes:** `ix_waste_logs_created`.

#### 12. `meal_polls`
- **Purpose:** Nightly and Flex-Slot Dish Choice Polls (1 poll per `(meal_date, meal_type)`).
- **Columns:** `id` `INTEGER` (PK); `meal_date` `DATE` (NOT NULL); `meal_type` `VARCHAR(20)` (NOT NULL); `title` `VARCHAR(160)` (NOT NULL); `created_by` `INTEGER` (FK→`users.id` SET NULL); `opens_at` `DATETIME` (NOT NULL); `closes_at` `DATETIME` (NOT NULL); `status` `VARCHAR(20)` (NOT NULL, default `open`); `winning_option_id` `INTEGER`; `auto_closed` `BOOLEAN` (default `False`); `auto_apply_winner` `BOOLEAN` (default `True`); `applied_to_menu` `BOOLEAN` (default `False`); `closed_early` `BOOLEAN` (default `False`); `poll_kind` `VARCHAR(20)` (default `slot`); `is_flex_slot` `BOOLEAN` (default `False`); `created_at` `DATETIME`; `closed_at` `DATETIME`.
- **Constraints:** `uq_meal_polls_date_type` (`meal_date`, `meal_type`) · `ck_meal_polls_window` (`opens_at < closes_at`) · `ck_meal_polls_type` (`'breakfast'`, `'lunch'`, `'snacks'`, `'dinner'`) · `ck_meal_polls_status` (`'open'`, `'closed'`).
- **Indexes:** `ix_meal_polls_meal_date`, `ix_meal_polls_status_date` (`status`, `meal_date`).

#### 13. `meal_poll_options`
- **Purpose:** Candidate dishes inside a poll with optional dietary tags.
- **Columns:** `id` `INTEGER` (PK); `poll_id` `INTEGER` (FK→`meal_polls.id` CASCADE, NOT NULL); `label` `VARCHAR(150)` (NOT NULL); `diet_tag` `VARCHAR(20)`.
- **Constraints:** `uq_meal_poll_options_poll_label` (`poll_id`, `label`).
- **Indexes:** `ix_meal_poll_options_poll_id`.

#### 14. `meal_poll_votes`
- **Purpose:** One vote per student per poll (editable until poll closes; deleted if student skips meal).
- **Columns:** `id` `INTEGER` (PK); `poll_id` `INTEGER` (FK→`meal_polls.id` CASCADE, NOT NULL); `option_id` `INTEGER` (FK→`meal_poll_options.id` CASCADE, NOT NULL); `user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `created_at` `DATETIME`; `updated_at` `DATETIME`.
- **Constraints:** `uq_meal_poll_votes_poll_user` (`poll_id`, `user_id`).
- **Indexes:** `ix_meal_poll_votes_option_id`, `ix_meal_poll_votes_poll_id`, `ix_meal_poll_votes_user_id`.

#### 15. `special_requests`
- **Purpose:** Quote-then-pay special dish, fasting/vrat, sick diet, and early/late meal pack requests.
- **Columns:** `id` `INTEGER` (PK); `student_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `dish_name` `VARCHAR(150)` (NOT NULL); `meal_date` `DATE` (NOT NULL); `meal_type` `VARCHAR(20)` (NOT NULL); `notes` `TEXT`; `status` `VARCHAR(30)` (default `pending_approval`); `price_paise` `INTEGER`; `manager_note` `TEXT`; `rejection_reason` `TEXT`; `not_prepared_reason` `TEXT`; `created_at`, `decided_at`, `paid_at`, `prepared_at`, `refunded_at`, `updated_at` (`DATETIME`).
- **Constraints:** `ck_special_requests_price_positive` (`NULL OR > 0`) · `ck_special_requests_meal_type` · `ck_special_requests_status` (`'pending_approval'`, `'awaiting_payment'`, `'paid'`, `'preparing'`, `'prepared'`, `'rejected'`, `'refunded'`, `'cancelled'`).
- **Indexes:** `ix_special_requests_meal_date`, `ix_special_requests_student_id`, `ix_special_requests_status_date` (`status`, `meal_date`).

#### 16. `notifications`
- **Purpose:** Per-user in-app alerts (cutoff nudges, polls, requests, top-ups, escalations, low-stock/expiring inventory).
- **Columns:** `id` `INTEGER` (PK); `user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `notif_type` `VARCHAR(40)` (NOT NULL); `title` `VARCHAR(160)` (NOT NULL); `message` `TEXT` (NOT NULL); `is_read` `BOOLEAN` (default `False`); `related_id` `INTEGER`; `created_at` `DATETIME`.
- **Indexes:** `ix_notifications_is_read`, `ix_notifications_user_id`, `ix_notifications_user_read_created` (`user_id`, `is_read`, `created_at`).

#### 17. `complaints`
- **Purpose:** Student-owned grievance tickets with 7-day SLA escalation and optional resolution rating.
- **Columns:** `id` `INTEGER` (PK); `student_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `meal_id` `INTEGER` (FK→`meals.id` SET NULL); `category` `VARCHAR(30)` (NOT NULL); `severity` `VARCHAR(20)` (default `normal`); `title` `VARCHAR(160)` (NOT NULL); `description` `TEXT` (NOT NULL); `status` `VARCHAR(30)` (default `open`); `manager_response` `TEXT`; `escalation_note` `TEXT`; `resolution_rating` `INTEGER`; `created_at`, `updated_at`, `resolved_at`, `escalated_at` (`DATETIME`).
- **Constraints:** `ck_complaints_status` (`'open'`, `'in_review'`, `'action_taken'`, `'resolved'`, `'escalated_overdue'`, `'escalated_warden'`, `'escalated_fscw'`) · `ck_complaints_category` (`'hygiene'`, `'food_quality'`, `'quantity'`, `'billing_refund'`, `'staff_behavior'`, `'other'`) · `ck_complaints_severity` (`'normal'`, `'high'`, `'urgent'`).
- **Indexes:** `ix_complaints_status_created` (`status`, `created_at`), `ix_complaints_student_id`.

#### 18. `complaint_escalation_logs`
- **Purpose:** Audit trail of automatic 7-day SLA breaches and student-triggered Chief Warden / FS&CW escalations.
- **Columns:** `id` `INTEGER` (PK); `complaint_id` `INTEGER` (FK→`complaints.id` CASCADE, NOT NULL); `trigger_type` `VARCHAR(30)` (NOT NULL); `previous_status` `VARCHAR(30)` (NOT NULL); `new_status` `VARCHAR(30)` (NOT NULL); `message` `TEXT` (NOT NULL); `created_at` `DATETIME`.
- **Constraints:** `ck_complaint_esc_logs_trigger` (`'auto_7day_sla'`, `'student_warden'`, `'student_fscw'`).
- **Indexes:** `ix_complaint_escalation_logs_complaint_id`.

#### 19. `missed_meal_care_requests`
- **Purpose:** Backup food, sick-care diet, infirmary referral, and shortage compensation requests.
- **Columns:** `id` `INTEGER` (PK); `student_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `meal_id` `INTEGER` (FK→`meals.id` SET NULL); `request_kind` `VARCHAR(30)` (NOT NULL); `reason` `TEXT` (NOT NULL); `needs_backup_food` `BOOLEAN` (default `True`); `needs_medical_assistance` `BOOLEAN` (default `False`); `status` `VARCHAR(30)` (default `pending`); `manager_response` `TEXT`; `compensation_paise` `INTEGER`; `created_at`, `updated_at`, `resolved_at` (`DATETIME`).
- **Constraints:** `ck_care_requests_status` (`'pending'`, `'approved_fulfilled'`, `'compensated'`, `'declined'`) · `ck_care_requests_kind` (`'food_shortage'`, `'late_arrival_valid'`, `'sick_care_meal'`, `'first_aid_referral'`) · `ck_care_requests_comp_nonneg` (`NULL OR >= 0`).
- **Indexes:** `ix_missed_meal_care_requests_meal_id`, `ix_missed_meal_care_requests_student_id`.

#### 20. `wallet_topups`
- **Purpose:** Pending/reviewed balance top-up requests for both Hostel Students and Day Scholars.
- **Columns:** `id` `INTEGER` (PK); `student_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `amount_paise` `INTEGER` (NOT NULL); `payment_method` `VARCHAR(30)` (NOT NULL); `reference_note` `VARCHAR(160)`; `status` `VARCHAR(20)` (default `pending`); `rejection_reason` `TEXT`; `reviewed_by` `INTEGER` (FK→`users.id` SET NULL); `created_at`, `reviewed_at` (`DATETIME`).
- **Constraints:** `ck_wallet_topups_amount_positive` (`> 0`) · `ck_wallet_topups_status` (`'pending'`, `'approved'`, `'rejected'`, `'cancelled'`) · `ck_wallet_topups_method` (`'upi'`, `'cash'`, `'bank_transfer'`).
- **Indexes:** `ix_wallet_topups_status_created` (`status`, `created_at`), `ix_wallet_topups_student_id`.

#### 21. `canteen_shared_passes`
- **Purpose:** Time-limited, spend-capped `CS-...` Day Scholar shared canteen passes.
- **Columns:** `id` `INTEGER` (PK); `owner_user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `share_code` `VARCHAR(64)` (UNIQUE, NOT NULL); `recipient_label` `VARCHAR(100)`; `max_amount_paise` `INTEGER` (NOT NULL); `spent_paise` `INTEGER` (default `0`); `single_use` `BOOLEAN` (default `True`); `expires_at` `DATETIME` (NOT NULL); `status` `VARCHAR(20)` (default `active`); `created_at`, `used_at`, `revoked_at` (`DATETIME`).
- **Constraints:** `ck_canteen_shared_status` (`'active'`, `'used'`, `'expired'`, `'revoked'`) · `ck_canteen_shared_max_pos` (`> 0`) · `ck_canteen_shared_spent_nonneg` (`>= 0`) · `ck_canteen_shared_spent_le_max` (`spent_paise <= max_amount_paise`).
- **Indexes:** `ix_canteen_shared_owner_status`, `ix_canteen_shared_passes_owner_user_id`, `ix_canteen_shared_passes_share_code` (unique), `ix_canteen_shared_status_expires` (`status`, `expires_at`).

#### 22. `canteen_transactions` *(Append-Only — ORM Guarded)*
- **Purpose:** Immutable Day Scholar canteen transaction ledger synced with `users.canteen_balance_paise`.
- **Columns:** `id` `INTEGER` (PK); `user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `shared_pass_id` `INTEGER` (FK→`canteen_shared_passes.id` SET NULL); `delta_paise` `INTEGER` (NOT NULL); `previous_balance_paise` `INTEGER`; `balance_after_paise` `INTEGER` (NOT NULL); `tx_type` `VARCHAR(30)` (NOT NULL); `note` `TEXT`; `actor_label` `VARCHAR(60)`; `performed_by` `INTEGER` (FK→`users.id` SET NULL); `created_at` `DATETIME`.
- **Constraints:** `ck_canteen_tx_delta_nonzero` (`!= 0`) · `ck_canteen_tx_balance_nonneg` (`>= 0`) · `ck_canteen_tx_type` (`'topup'`, `'canteen_scan'`, `'shared_scan'`, `'refund'`).
- **Indexes:** `ix_canteen_transactions_user_id`, `ix_canteen_tx_user_created` (`user_id`, `created_at`).

#### 23. `admin_audit_logs` *(Append-Only — ORM Guarded, v1.1)*
- **Purpose:** Centralized immutable audit log for user edits/freezes/resets/deletes, top-up reviews, inventory updates, and hygiene logs.
- **Columns:** `id` `INTEGER` (PK); `actor_user_id` `INTEGER` (FK→`users.id` SET NULL); `actor_label` `VARCHAR(80)` (NOT NULL); `action` `VARCHAR(60)` (NOT NULL); `target_type` `VARCHAR(40)` (NOT NULL); `target_id` `VARCHAR(40)`; `summary` `TEXT` (NOT NULL); `created_at` `DATETIME`.
- **Indexes:** `ix_admin_audit_logs_created`, `ix_admin_audit_logs_action`.

#### 24. `meal_ratings` *(v1.1)*
- **Purpose:** Check-in-gated 1–5★ student meal ratings (unique per `(user_id, meal_id)`).
- **Columns:** `id` `INTEGER` (PK); `user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `meal_id` `INTEGER` (FK→`meals.id` CASCADE, NOT NULL); `rating` `INTEGER` (NOT NULL); `taste`, `quality`, `quantity`, `temperature`, `hygiene`, `menu_preference` (`INTEGER`); `comment` `TEXT`; `created_at` `DATETIME`.
- **Constraints:** `uq_meal_ratings_user_meal` (`user_id`, `meal_id`) · `ck_meal_ratings_overall` (`1..5`).
- **Indexes:** `ix_meal_ratings_created`, `ix_meal_ratings_meal_id`, `ix_meal_ratings_user_id`.

#### 25. `ingredients` *(v1.1)*
- **Purpose:** Pantry master catalog with stock, reorder thresholds, per-plate consumption rate, supplier info, and expiry date.
- **Columns:** `id` `INTEGER` (PK); `name` `VARCHAR(100)` (UNIQUE, NOT NULL); `category` `VARCHAR(24)` (default `other`); `unit` `VARCHAR(16)` (default `kg`); `current_stock` `NUMERIC(10,2)` (default `0.00`); `reorder_level` `NUMERIC(10,2)` (default `5.00`); `per_plate_qty` `NUMERIC(8,4)`; `unit_cost_paise` `INTEGER`; `supplier_name` `VARCHAR(120)`; `supplier_phone` `VARCHAR(30)`; `expiry_date` `DATE`; `updated_at` `DATETIME`.
- **Constraints:** `ck_ingredients_category` (`'grain'`, `'dal_legume'`, `'vegetable'`, `'oil_spice'`, `'dairy'`, `'protein'`, `'other'`) · `ck_ingredients_unit` (`'kg'`, `'L'`, `'pcs'`, `'dozen'`) · `ck_ingredients_stock_nonneg` (`>= 0`) · `ck_ingredients_reorder_nonneg` (`>= 0`).
- **Indexes:** `ix_ingredients_name` (unique).

#### 26. `inventory_transactions` *(v1.1)*
- **Purpose:** Stock movement log for purchases, consumption, wastage, and adjustments (no ORM delete/update hook, API append-only).
- **Columns:** `id` `INTEGER` (PK); `ingredient_id` `INTEGER` (FK→`ingredients.id` CASCADE, NOT NULL); `delta_qty` `NUMERIC(10,2)` (NOT NULL); `stock_after` `NUMERIC(10,2)` (NOT NULL); `tx_type` `VARCHAR(20)` (NOT NULL); `unit_cost_paise` `INTEGER`; `note` `TEXT`; `actor_label` `VARCHAR(80)` (default `Manager`); `created_at` `DATETIME`.
- **Constraints:** `ck_inv_tx_type` (`'purchase'`, `'consumption'`, `'wastage'`, `'adjustment'`) · `ck_inv_tx_delta_nonzero` (`!= 0`).
- **Indexes:** `ix_inv_tx_ingredient_created`, `ix_inventory_transactions_ingredient_id`.

#### 27. `hygiene_logs` *(v1.1)*
- **Purpose:** Daily kitchen food-safety, water, sanitation, staff gear, cold-storage temperature, pest, waste, and allergen checklist records.
- **Columns:** `id` `INTEGER` (PK); `log_date` `DATE` (NOT NULL); `shift` `VARCHAR(20)` (default `morning`); `inspector_name` `VARCHAR(100)` (NOT NULL); 8 `BOOLEAN` flags (`kitchen_clean`, `water_tested`, `utensils_sanitized`, `staff_gloves_caps`, `storage_temp_ok`, `pest_control_ok`, `waste_segregated`, `allergen_checked`, all default `True`); `storage_temp_c` `NUMERIC(5,1)`; `prep_completed_at` `VARCHAR(40)`; `notes` `TEXT`; `status` `VARCHAR(24)` (default `passed`); `logged_by` `INTEGER` (FK→`users.id` SET NULL); `created_at` `DATETIME`.
- **Constraints:** `ck_hygiene_shift` (`'morning'`, `'afternoon'`, `'evening'`) · `ck_hygiene_status` (`'passed'`, `'attention_needed'`).
- **Indexes:** `ix_hygiene_logs_date`.

#### 28. `dean_notification_preferences` *(v2.1)*
- **Purpose:** Server-synced, non-PII alert toggle preferences for `dean` accounts (`urgent_grievances`, `overdue_grievances`, `kitchen_hygiene`, `food_safety`, `institutional_updates`).
- **Columns:** `user_id` `INTEGER` (PK, FK→`users.id` CASCADE); 5 `BOOLEAN` flags (all default `True`); `updated_at` `DATETIME`.

#### 29. `issued_pass_codes` *(v2.1)*
- **Purpose:** Tracks unique, non-repeatable CSPRNG 4-digit numeric pass codes (`0000`–`9999`) across Hostel Meal passes, Guest passes, Meal Transfers, Day Scholar Canteen passes, and Shared Canteen passes.
- **Columns:** `id` `INTEGER` (PK); `code` `VARCHAR(4)` (NOT NULL, indexed); `active_code` `VARCHAR(4)` (UNIQUE, nullable — set to `NULL` when retired/used/revoked/rotated so both SQLite and PostgreSQL enforce active uniqueness); `pass_kind` `VARCHAR(24)` (NOT NULL); `user_id` `INTEGER` (FK→`users.id` CASCADE); `meal_id` `INTEGER` (FK→`meals.id` CASCADE); `ref_id` `INTEGER`; `is_active` `BOOLEAN` (default `True`); `used_at` `DATETIME`; `created_at` `DATETIME`.
- **Constraints:** `ck_issued_pass_codes_kind` (`'meal_pass'`, `'guest_pass'`, `'meal_transfer'`, `'canteen_pass'`, `'canteen_share'`).
- **Indexes:** `ix_issued_pass_codes_code_created`, `ix_issued_pass_codes_lookup`.

#### 30. `monthly_bills` *(v2.1)*
- **Purpose:** Auto-updated monthly mess & canteen statement per student (`accruing` during the active IST month, auto-finalized at month-end). Informational summary only for Hostel Students (regular meals do not deduct from the credit wallet).
- **Columns:** `id` `INTEGER` (PK); `user_id` `INTEGER` (FK→`users.id` CASCADE, NOT NULL); `bill_month` `VARCHAR(7)` (`YYYY-MM`, NOT NULL); `role_snapshot` `VARCHAR(20)` (NOT NULL); `meals_scheduled_count`, `meals_attended_count`, `meals_skipped_count`, `meals_missed_count` (excluding meals prior to `user.created_at`); `gross_meal_charge_paise`, `attended_meal_value_paise`, `skip_credits_paise`, `guest_passes_paise`, `special_requests_paise`, `walkin_penalties_paise`, `compensation_credits_paise`, `topups_paise`, `canteen_spend_paise`, `net_payable_paise`, `closing_balance_paise`; `status` (`'accruing'`, `'finalized'`); `finalized_at`, `updated_at`.
- **Constraints:** `uq_monthly_bills_user_month` (`user_id`, `bill_month`) · `ck_monthly_bills_role` (`'student'`, `'day_scholar'`) · `ck_monthly_bills_status` (`'accruing'`, `'finalized'`).
- **Indexes:** `ix_monthly_bills_month_status`.

---

## 8. API Documentation (105 Endpoints)

Introspected directly from FastAPI routers. Standard error responses: `400` (validation/domain state), `401` (missing/expired/revoked JWT), `402` (insufficient balance on canteen share/redeem), `403` (role/cutoff/disabled endpoint), `404` (missing resource), `409` (duplicate/conflict/tie), `422` (Pydantic schema mismatch), `429` (login rate limit + `Retry-After`).

### 8.1 Health (`app.main` — 1 Route)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | None | `{"status": "ok"}` (`200`) |

### 8.2 Auth (`app.routers.auth` — 6 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public (Disabled) | `RegisterRequest` | Always `403` |
| `POST` | `/api/auth/login` | Public (Rate-limited) | `LoginRequest` (`identifier`/`email`, `password`, `expected_role`) | `AuthResponse` (`200`) |
| `GET` | `/api/auth/me` | `get_current_user` | None | `UserOut` (`200`) |
| `PATCH` | `/api/auth/me` | `get_current_user` | `ProfileUpdateRequest` (non-managers restricted to `phone`/`diet_preference`) | `UserOut` (`200`) |
| `POST` | `/api/auth/change-password` | `get_current_user` | `ChangePasswordRequest` | `dict` incl. refreshed `user` (`200`) |
| `POST` | `/api/auth/logout-all` | `get_current_user` | None | `dict` message (`200`) |

### 8.3 Canteen & Account Provisioning (`app.routers.canteen` — 15 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/manager/users` | `require_manager` | Query: `role` (`all`/`student`/`day_scholar`/`manager`/`dean`) | `list[UserOut]` (`200`) |
| `POST` | `/api/manager/users` | `require_manager` | `ProvisionUserRequest` | `UserOut` (`201`) |
| `POST` | `/api/manager/users/import-csv` | `require_manager` | `CsvImportRequest` (`csv_text`) | `CsvImportResponse` (`200`) |
| `PATCH` | `/api/manager/users/{user_id}` | `require_manager` | `ManagerUpdateUserRequest` (blocks `manager`/`dean`) | `UserOut` (`200`) |
| `POST` | `/api/manager/users/{user_id}/reset-password` | `require_manager` | `ManagerResetPasswordRequest` (sets reset flag + revokes JWTs) | `dict` (`200`) |
| `DELETE` | `/api/manager/users/{user_id}` | `require_manager` | Path: `user_id` (blocks balance `> 0`, self, `manager`/`dean`) | `DeleteUserResponse` (`200`) |
| `GET` | `/api/canteen/pass` | `require_day_scholar` | None | `CanteenPassOut` (`200`) |
| `POST` | `/api/canteen/topup` | `require_day_scholar` | `CanteenTopupRequest` (**`403` when `VERCEL` unless overridden**) | `CanteenPassOut` (`200`) |
| `POST` | `/api/canteen/freeze` | `require_day_scholar` | `CanteenFreezeRequest` | `CanteenPassOut` (`200`) |
| `POST` | `/api/canteen/rotate-qr` | `require_day_scholar` | None | `CanteenPassOut` (`200`) |
| `POST` | `/api/canteen/shares` | `require_day_scholar` | `CanteenShareCreateRequest` | `CanteenSharedPassOut` (`201`) |
| `POST` | `/api/canteen/shares/{share_id}/revoke` | `require_day_scholar` | Path: `share_id` | `CanteenSharedPassOut` (`200`) |
| `GET` | `/api/canteen/transactions` | `require_day_scholar` | None | `list[CanteenTransactionOut]` (`200`) |
| `POST` | `/api/manager/canteen/redeem` | `require_manager` | `CanteenRedeemRequest` (`code`, `amount_paise`, `note`) | `CanteenRedeemOut` (`200`) |
| `GET` | `/api/manager/canteen/ledger` | `require_manager` | None | `list[CanteenTransactionOut]` (`200`) |

### 8.4 Student Meals, Wallet & Guest Passes (`app.routers.student` — 8 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/meals/upcoming` | `require_student` | None (4-day IST window) | `list[UpcomingMealOut]` (`200`) |
| `POST` | `/api/meals/{meal_id}/preference` | `require_student` | `PreferenceRequest` (`status`, `skip_reason`, `skip_note`) | `PreferenceResponse` (`200`) |
| `POST` | `/api/meals/bulk-skip` | `require_student` | `BulkSkipRequest` (`meal_ids`, `skip_reason`, `skip_note`) | `BulkSkipResponse` (`200`) |
| `GET` | `/api/wallet` | `require_student` | None | `WalletResponse` (`200`) |
| `GET` | `/api/guest-passes` | `require_student` | None | `list[GuestPassOut]` (`200`) |
| `POST` | `/api/guest-passes` | `require_student` | `GuestPassCreateRequest` | `GuestPassResponse` (`201`) |
| `POST` | `/api/guest-passes/range` | `require_student` | `GuestPassRangeCreateRequest` (max 7 days, qty `1–3`) | `dict` (`201`) |
| `POST` | `/api/guest-passes/{pass_id}/cancel` | `require_student` | Path: `pass_id` | `GuestPassResponse` (`200`) |

### 8.5 Wallet Top-Ups (`app.routers.topups` — 4 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/wallet/topups` | `get_current_user` | None (manager sees all; others see own) | `list[WalletTopupOut]` (`200`) |
| `POST` | `/api/wallet/topups` | `student` / `day_scholar` | `WalletTopupCreateRequest` | `WalletTopupOut` (`201`) |
| `POST` | `/api/wallet/topups/{topup_id}/cancel` | `student` / `day_scholar` | Path: `topup_id` | `WalletTopupOut` (`200`) |
| `POST` | `/api/manager/wallet/topups/{topup_id}/review` | `require_manager` | `WalletTopupReviewRequest` (`approve`/`reject`, `reason`) | `WalletTopupOut` (`200`) |

### 8.6 Polls, Special Requests, Weekly Menu, Clock & Notifications (`app.routers.community` — 20 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/time` | Public | None | `ServerTimeResponse` (`200`) |
| `GET` | `/api/schedules/standard` | Public | None (`Cache-Control: 1h/24h`) | `list[StandardSlotScheduleOut]` (`200`) |
| `GET` | `/api/menu/weekly` | `require_hostel_or_manager` | None | `dict` presets + 7d overlays (`200`) |
| `GET` | `/api/notifications` | `get_current_user` | None (auto-emits cutoff & inventory alerts) | `NotificationListResponse` (`200`) |
| `POST` | `/api/notifications/{notif_id}/read` | `get_current_user` | Path: `notif_id` (ownership checked) | `NotificationOut` (`200`) |
| `POST` | `/api/notifications/read-all` | `get_current_user` | None | `{"updated": n}` (`200`) |
| `DELETE` | `/api/notifications` | `get_current_user` | None | `{"deleted": n}` (`200`) |
| `GET` | `/api/polls` | `require_hostel_or_manager` | Query: `scope` (`today`/`all`) | `list[PollOut]` (`200`) |
| `POST` | `/api/polls/{poll_id}/vote` | `require_student` | `PollVoteRequest` (`option_id`) | `PollOut` (`200`) |
| `POST` | `/api/manager/polls` | `require_manager` | `PollCreateRequest` | `PollOut` (`201`) |
| `PATCH` | `/api/manager/polls/{poll_id}` | `require_manager` | `PollUpdateRequest` | `PollOut` (`200`) |
| `DELETE` | `/api/manager/polls/{poll_id}` | `require_manager` | Path: `poll_id` | `dict` (`200`) |
| `POST` | `/api/manager/polls/{poll_id}/close` | `require_manager` | `PollCloseRequest` (`winning_option_id?`) | `PollOut` (`200`) |
| `POST` | `/api/manager/polls/{poll_id}/apply-winner` | `require_manager` | Path: `poll_id` | `PollApplyWinnerResponse` (`200`) |
| `GET` | `/api/special-requests` | `require_hostel_or_manager` | None | `list[SpecialRequestOut]` (`200`) |
| `POST` | `/api/special-requests` | `require_student` | `SpecialRequestCreate` | `SpecialRequestOut` (`201`) |
| `POST` | `/api/special-requests/{request_id}/cancel` | `require_student` | Path: `request_id` | `SpecialRequestOut` (`200`) |
| `POST` | `/api/special-requests/{request_id}/pay` | `require_student` | Path: `request_id` | `SpecialRequestOut` (`200`) |
| `POST` | `/api/manager/special-requests/{request_id}/decision` | `require_manager` | `SpecialRequestDecisionRequest` | `SpecialRequestOut` (`200`) |
| `POST` | `/api/manager/special-requests/{request_id}/fulfill` | `require_manager` | `SpecialRequestFulfillRequest` | `SpecialRequestOut` (`200`) |

### 8.7 Complaints & Escalation (`app.routers.complaints` — 7 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/complaints/contacts` | `require_hostel_or_manager` | None | `EscalationContactsOut` (`200`) |
| `PATCH` | `/api/manager/complaints/contacts` | `require_manager` | `EscalationContactsUpdateRequest` | `EscalationContactsOut` (`200`) |
| `GET` | `/api/complaints` | `require_hostel_or_manager` | None (auto-escalates 7d+ overdue) | `list[ComplaintOut]` (`200`) |
| `POST` | `/api/complaints` | `require_student` | `ComplaintCreateRequest` | `ComplaintOut` (`201`) |
| `POST` | `/api/manager/complaints/{complaint_id}/respond` | `require_manager` | `ComplaintRespondRequest` (`in_review`/`action_taken`) | `ComplaintOut` (`200`) |
| `POST` | `/api/complaints/{complaint_id}/escalate` | `require_student` | `ComplaintEscalateRequest` (`warden`/`fscw`) | `ComplaintOut` (`200`) |
| `POST` | `/api/complaints/{complaint_id}/resolve` | `require_student` | `ComplaintStudentResolveRequest` (`confirm_resolve`/`follow_up`, `resolution_rating?`) | `ComplaintOut` (`200`) |

### 8.8 Welfare, Charter & Medical Guide (`app.routers.welfare` — 6 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/welfare/charter` | Public | None (`Cache-Control: 1h/24h`) | `WelfareCharterOut` (`200`) |
| `GET` | `/api/welfare/medical-guide` | Public | None (`Cache-Control: 1h/24h`) | `MedicalGuideOut` (`200`) |
| `GET` | `/api/care-requests` | `require_hostel_or_manager` | None | `list[CareRequestOut]` (`200`) |
| `POST` | `/api/care-requests` | `require_student` | `CareRequestCreate` | `CareRequestOut` (`201`) |
| `POST` | `/api/manager/care-requests/{request_id}/resolve` | `require_manager` | `CareRequestResolveRequest` | `CareRequestOut` (`200`) |
| `GET` | `/api/manager/welfare/summary` | `require_manager` | None | `WelfareSummaryOut` (`200`) |

### 8.9 Rescue, Transfers & No-Show Stats (`app.routers.rescue` — 7 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/transfers` | `require_student` | None | `MealTransferListResponse` (`200`) |
| `POST` | `/api/transfers` | `require_student` | `MealTransferCreateRequest` | `MealTransferOut` (`201`) |
| `POST` | `/api/transfers/{transfer_id}/cancel` | `require_student` | Path: `transfer_id` | `MealTransferOut` (`200`) |
| `GET` | `/api/student/no-show-stats` | `require_student` | None | `NoShowStatsResponse` (`200`) |
| `GET` | `/api/manager/surplus-alerts` | `require_manager` | Query: `meal_id?` | `list[SurplusAlertOut]` (`200`) |
| `POST` | `/api/manager/surplus-alerts` | `require_manager` | `SurplusAlertCreateRequest` | `SurplusAlertOut` (`201`) |
| `PATCH` | `/api/manager/surplus-alerts/{alert_id}` | `require_manager` | `SurplusAlertUpdateRequest` | `SurplusAlertOut` (`200`) |

### 8.10 Manager Ops, Check-In, Forecasting, Analytics & PDF (`app.routers.manager` — 15 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/manager/meals` | `require_manager` | Query: `scope` (`upcoming_7`/`all`) | `list[ManagerMealOut]` (`200`) |
| `POST` | `/api/manager/meals` | `require_manager` | `MealCreateRequest` | `MealOut` (`201`) |
| `PATCH` | `/api/manager/meals/{meal_id}` | `require_manager` | `MealUpdateRequest` | `MealOut` (`200`) |
| `POST` | `/api/manager/meals/apply-preset` | `require_manager` | `ApplyMenuPresetRequest` (`mode`, `scope`, `target_date`) | `list[MealOut]` (`200`) |
| `GET` | `/api/manager/today-prep` | `require_manager` | None | `list[TodayPrepSlotOut]` (`200`) |
| `GET` | `/api/manager/prep-summary` | `require_manager` | Query: `meal_id` | `PrepSummaryResponse` (`200`) |
| `GET` | `/api/manager/meals/{meal_id}/unresponsive` | `require_manager` | Path: `meal_id` | `list[UnresponsiveStudentOut]` (`200`) |
| `POST` | `/api/manager/meals/{meal_id}/nudge` | `require_manager` | `MealNudgeRequest` (`user_ids`, `channel`) | `MealNudgeResponse` (`200`) |
| `POST` | `/api/manager/meals/{meal_id}/mark-response` | `require_manager` | `MarkStudentResponseRequest` | `MarkStudentResponseOut` (`200`) |
| `POST` | `/api/manager/checkin/verify` | `require_manager` | `CheckinVerifyRequest` (`meal_id`, `qr_payload`) | `CheckinVerifyResponse` (`200`) |
| `POST` | `/api/manager/checkin/emergency-walkin` | `require_manager` | `EmergencyWalkinRequest` (`meal_id`, `user_id`) | `EmergencyWalkinResponse` (`200`) |
| `GET` | `/api/manager/forecast` | `require_manager` | Query: `days` (`1..30`, default `7`) | `list[MealForecastItem]` (`200`) |
| `POST` | `/api/manager/waste` | `require_manager` | `WasteLogRequest` (`meal_id`, `cooked_kg`, `leftover_kg`, `notes`) | `WasteLogOut` (`201`) |
| `GET` | `/api/manager/analytics` | `require_manager` | Query: `days?` (`1..365`) | `AnalyticsResponse` (`200`) |
| `GET` | `/api/manager/reports/export-pdf` | `require_manager_or_dean` | Query: `report_type`, `from_date`, `to_date` (`<= 366d`) | `application/pdf` (`200`) |

### 8.11 Institutional Modules (`app.routers.institutional` — 16 Routes)
| Method | Route | Auth | Params / Body | Response (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/meals/ratings/mine` | `require_student` | None (latest 60) | `list[dict]` (`200`) |
| `POST` | `/api/meals/{meal_id}/rating` | `require_student` | `MealRatingCreateRequest` (check-in gated) | `dict` (`201`) |
| `GET` | `/api/manager/ratings/summary` | `require_manager_or_dean` | Query: `days` (`1..365`, default `30`) | `dict` anonymous aggregates (`200`) |
| `GET` | `/api/manager/inventory` | `require_manager` | None | `list[dict]` (`200`) |
| `POST` | `/api/manager/inventory/seed-starter` | `require_manager` | None | `{"added": n, "total": m}` (`200`) |
| `POST` | `/api/manager/inventory` | `require_manager` | `IngredientCreateRequest` | `dict` (`201`) |
| `PATCH` | `/api/manager/inventory/{ingredient_id}` | `require_manager` | `IngredientUpdateRequest` | `dict` (`200`) |
| `POST` | `/api/manager/inventory/{ingredient_id}/tx` | `require_manager` | `InventoryTxCreateRequest` | `dict` (`201`) |
| `GET` | `/api/manager/inventory/transactions` | `require_manager` | Query: `limit` (`1..200`, default `40`) | `list[dict]` (`200`) |
| `GET` | `/api/manager/procurement/suggestions` | `require_manager` | Query: `days` (`1..7`, default `3`) | `dict` (`is_estimate: true`) (`200`) |
| `GET` | `/api/manager/hygiene` | `require_manager` | None (latest 40) | `list[dict]` (`200`) |
| `POST` | `/api/manager/hygiene` | `require_manager` | `HygieneLogCreateRequest` | `dict` (`201`) |
| `GET` | `/api/menu/allergens` | `require_hostel_or_manager` | None | `dict` Regular matrix + note (`200`) |
| `GET` | `/api/executive/notification-preferences` | `require_dean` | None | `dict` (5 booleans + `updated_at`) (`200`) |
| `PATCH` | `/api/executive/notification-preferences` | `require_dean` | `DeanNotificationPrefsUpdateRequest` | `dict` (5 booleans + `updated_at`) (`200`) |
| `GET` | `/api/executive/overview` | `require_manager_or_dean` | Query: `range` (`daily`/`weekly`/`monthly`/`custom`), `from_date`, `to_date` (max 366d) | `dict` non-PII + `period_days` (`200`) |
| `GET` | `/api/executive/audit-logs` | `require_manager_or_dean` | Query: `limit` (`1..100`, default `40`) | `list[dict]` (PII-redacted for Dean) (`200`) |
| `GET` | `/api/manager/audit-logs` | `require_manager` | Query: `limit` (`1..100`, default `50`) | `list[dict]` (`200`) |

---

## 9. Dashboards, Analytics & Calculation Reference

### 9.1 Standard IST Meal Timings, Opt-Out Cutoffs & Rates (`schedules.py`)

| Meal Slot | Serving Window (IST) | Opt-Out Cutoff (IST) | Skip Credit | Guest Pass Price | Standard Nightly Poll |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **Breakfast** | 7:30–9:30 AM *(Weekends: 8:00–10:00 AM)* | 10:00 PM *(previous night)* | `₹30` (`3000` p) | `₹45` (`4500` p) | 6:00–10:00 PM *(1d before)* |
| **Lunch** | 12:30–2:30 PM | 9:00 AM *(same day)* | `₹45` (`4500` p) | `₹60` (`6000` p) | 6:00–10:00 PM *(1d before)* |
| **Evening Snacks** | 5:00–6:00 PM | 2:30 PM *(same day)* | `₹20` (`2000` p) | `₹30` (`3000` p) | 6:00–10:00 PM *(1d before)* |
| **Dinner** | 8:00–10:00 PM | 4:30 PM *(same day)* | `₹45` (`4500` p) | `₹60` (`6000` p) | 6:00–10:00 PM *(1d before)* |

### 9.2 Prep Board Calculations (`confirmations.py`, `routers/manager.py`)
- `confirmed_eating`: explicit `meal_preferences.status == 'eating'` rows for `role == 'student'`.
- `confirmed_skipped`: explicit `meal_preferences.status == 'skipped'` rows.
- `not_responded_count`: `max(0, total_students - confirmed_eating - confirmed_skipped)`.
- `plates_to_prepare` (confirmed only): `confirmed_eating + active_guest_passes + used_guest_passes`.
- `estimated_plates_incl_default` (also `plates_to_cook` on `prep-summary`): `max(0, total_students - confirmed_skipped) + active_guest_passes + used_guest_passes`.
- `unclaimed_plates`: `max(0, plates_to_cook - checked_in_count)`.
- `dietary_counts`: live count of `users.diet_preference` (`veg`, `non_veg`, `eggetarian`, `jain`, `unspecified`) across all Hostel Students **excluding** those who skipped that meal.

### 9.3 WMA Demand Forecaster & Smart No-Show Buffer (`forecast.py`)
- **History Lookup:** Matches past meals sharing `(meal_type, weekday)` via 4 flat batched SQL queries (zero N+1 loops).
- **4-Week Weighted Moving Average:** Weights `[0.40, 0.30, 0.20, 0.10]` (most recent first).
  - `0` historical meals → safe cold-start baseline `0.85` (`default_baseline`).
  - `1–3` historical meals → renormalized WMA (`partial_wma`).
  - `>= 4` historical meals → exact 4-week WMA (`wma_4week`).
- **Day Tag Adjustment (`DAY_TAG_FACTORS`):** `normal = 1.00`, `exam_week = 0.95`, `festive_special = 1.00`, `campus_special = 1.00`, `holiday = 0.60`. Clamped to `[0.0, 1.0]`.
- **Estimated Plates:** `round(rate * total_students)`.
- **Smart No-Show Buffer:** For past observed check-in/waste sessions: `no_show_rate = max(0, (booked - checkins) / booked)`. If average `no_show_pct >= 2.0%`, recommends `min(20.0, round(no_show_pct * 0.85, 1))%` trim off `booked_baseline`. *(Note: `Apply to Prep` toggle in `AnalyticsPage.jsx` is currently client-side preview state only.)*

### 9.4 Waste, Savings & Estimate Formulas (Actual vs. Estimated)

| Metric | Location | Formula / Constant | Classification |
| :--- | :--- | :--- | :--- |
| `waste_pct` (Post-Meal) | `manager.py`, `institutional.py` | `(leftover_kg / cooked_kg) * 100` *(if `cooked_kg > 0`)* | **Actual** (from logged weights) |
| `estimated_food_saved_kg` | `manager.py` (`/analytics`), `institutional.py` (`/executive`), `pdf_reports.py` | `skipped_meals * 0.35 kg` | **Estimate** |
| `estimated_no_show_waste_kg` | `rescue.py` (`/student/no-show-stats`) | `no_shows * 0.30 kg` | **Estimate** *(note `0.30 kg` differs from `0.35 kg` skip constant)* |
| `estimated_monthly_savings_paise` | `institutional.py` (`/executive`) | `(skipped_cnt / days) * 30 * 3500` (`₹35` avg plate cost) | **Estimate** |
| `estimated_annual_savings_paise` | `institutional.py` (`/executive`) | `(skipped_cnt / days) * 365 * 3500` | **Estimate** |
| `total_rebates_paise` | `manager.py` (`/analytics`) | `SUM(delta_paise)` across `opt_out_credit`, `opt_in_reversal`, `walkin_penalty` | **Actual** ledger sum |
| `daily_participation_pct` | `institutional.py` (`/executive`) | `((students * meals - skipped) / (students * meals)) * 100` | **Actual** opt-out participation |
| `avg_meal_rating` & `low_rated_dishes` | `institutional.py` | Mean of check-in-gated `meal_ratings.rating`; dishes `< 3.5★` flagged | **Actual** verified ratings |
| `estimated_required` (Procurement) | `institutional.py` | `SUM(forecast.estimated_plates) * ingredient.per_plate_qty` | **Estimate** |
| **Impact Calculator** (`ImpactCalculatorSection.jsx`) | Client-side only | `dailyScheduled = pop * 4`; `traditionalCooked = dailyScheduled * part%`; `traditionalWasteKgDay = traditionalCooked * (optOut% + noShow%) * unclaimedWasteKg`; `platesSavedDay = dailyScheduled * optOut% * 0.75 + traditionalCooked * noShow% * 0.5`; `monthlySavings = platesSavedDay * days * cost`; `wasteAvoidedKgMonth = platesSavedMonth * plateWeightKg` | **Simulation** *(see discrepancy note below)* |

> **Documented Calculation Discrepancy (Impact Calculator):** `wasteAvoidedKgMonth` multiplies saved plates by `plateWeightKg` (default `0.45 kg`), while the `Before vs After Estimate (kg)` chart uses `unclaimedWasteKg` (default `0.35 kg`). Additionally, `optOutsPreventedDay` multiplies `optOutPct` against `dailyScheduled` (`100%`) rather than `traditionalCooked` (`participationPct%`), which can clamp `wasteReductionPct` at `95%`.

---

## 10. Security and Privacy

### 10.1 Verified Security Controls
- **Passwords:** `bcrypt` hashing with per-user random salt (`<= 72` UTF-8 bytes enforced in backend). Public registration disabled (`403`).
- **Account Provisioning & Forced Reset:** Manager-created and password-reset accounts force `must_change_password = True` before accessing any dashboard.
- **JWT Handling:** HS256 signed with `<PLATEWISE_SECRET_KEY>` (ephemeral random fallback warns loudly if PostgreSQL is active without env var). Enforces `typ` claim isolation (`access` vs `meal_qr` vs `canteen_qr`), `24h` API/canteen expiry, `48h` meal QR expiry, and `tv` (`token_version`) check against `users.token_version`.
- **Immediate Session Revocation:** `POST /api/auth/logout-all`, Manager `reset-password`, and Manager `canteen_frozen=True` all increment `token_version`, immediately invalidating prior JWTs (`401`).
- **Login Rate Limiting:** In-memory sliding window (`10` failures / `60s` per `<client_ip>:<identifier>` → `429` + `Retry-After`).
- **Production Self-Topup Guard:** `POST /api/canteen/topup` checks `ALLOW_DIRECT_CANTEEN_TOPUP` (defaulting to `false` when `VERCEL` is set → `403`).
- **QR & Replay Protection:** Compact `PM-` and `CP-` codes use HMAC-SHA256 truncated over a human-readable alphabet (`23456789ABCDEFGHJKLMNPQRSTUVWXYZ`) verified via `hmac.compare_digest`. Rotating Day Scholar QR increments `canteen_qr_version`. Atomic DB locks (`SELECT ... FOR UPDATE` on Postgres; `BEGIN IMMEDIATE` on SQLite) + unique check-in constraints block duplicate scans and student+transfer double-eat races.
- **Ledger & Audit Immutability:** ORM `before_update` & `before_delete` hooks block modifications/deletes on `credit_ledger`, `canteen_transactions`, and `admin_audit_logs`.
- **Privacy Filtering:** Dean `/executive` overview and `executive_summary` PDF omit all student names, emails, IDs, phones, room numbers, complaint text, and medical notes. PlateWise does not collect religion.
- **Demo / Production Separation:** `DemoAccountsPanel` is hidden unless `VITE_SHOW_DEMO_LOGIN=true`. `scripts/reset_demo.py` requires explicit `--yes` and never runs on startup.

### 10.2 Verified Security / Audit Gaps
- Login rate limiter is **in-memory per process** (not shared across serverless replicas; Redis/Upstash needed for strict campus-wide lockout).
- `POST /api/auth/change-password` does not bump `token_version` (existing sessions on other devices stay valid until expiry).
- `POST /api/manager/users` and `POST /api/manager/users/import-csv` do not write `admin_audit_logs` rows.
- `WalletPage.jsx` CSV statement export does not neutralize leading spreadsheet formula characters (`=`, `+`, `-`, `@`).
- `GET /api/wallet/topups` uses `get_current_user` (harmless for `dean` since it filters to `student_id == viewer.id`, returning `[]`, though role-gating is cleaner).
- `DemoAccountsPanel` defaults `showPassword` to `true` when `VITE_SHOW_DEMO_LOGIN=true`.
- Unused legacy env var `PLATEWISE_ONETIME_RESET_TOKEN` remains in Vercel Production Dashboard (endpoint already removed, returns `404`).

---

## 11. UI/UX, Navigation & Performance Architecture

### 11.1 Complete Frontend Route Inventory

| Path | Role(s) | Page Component | Purpose |
| :--- | :--- | :--- | :--- |
| `/login` | Public | `LoginPage.jsx` | Role-scoped ID/Email sign-in + env-gated `DemoAccountsPanel` |
| *(Gate)* | Any (`must_change_password`) | `SetNewPasswordPage.jsx` | Forced first-login password replacement |
| `/meals` | `student` | `StudentDashboard.jsx` | 4-day meal planning, Eat/Skip, Bulk Skip, Rate, Transfer |
| `/weekly-menu` | `student` | `WeeklyMenuPage.jsx` | Mon–Sun routine table/cards, mode previews, poll popover |
| `/qr` | `student` | `StudentMyQrView.jsx` | Meal QR, backup `PM-` code, sent/received `MT-` transfers |
| `/wallet` | `student` | `WalletPage.jsx` | Wallet balance, monthly strip, CSV export, top-ups, guest passes |
| `/polls` | `student`, `manager` | `PollsPage.jsx` | Live/History voting (student); CRUD/close/tie-break (manager) |
| `/requests` | `student`, `manager` | `SpecialRequestsPage.jsx` | Special meals (`?section=dishes`) & top-up reviews (`?section=topups`) |
| `/complaints` | `student`, `manager` | `ComplaintsPage.jsx` | Issues (`?section=complaints`), Care (`?section=care`), Charter (`?section=rules`) |
| `/pass` | `day_scholar` | `DayScholarDashboard.jsx` | Canteen QR, backup `CP-` code, freeze/rotate, 2-step UPI top-up |
| `/share` | `day_scholar` | `DayScholarDashboard.jsx` | Create/monitor/revoke time- & spend-capped `CS-` passes |
| `/transactions` | `day_scholar` | `DayScholarDashboard.jsx` | Canteen transaction history ledger |
| `/prep` | `manager` | `ManagerPrepBoard.jsx` | Today's 4 slots, dietary counts, outreach nudges, surplus & Donate Food |
| `/scanner` | `manager` | `CounterScanner.jsx` | Dual-engine continuous QR scanner, gallery upload, manual code drawer |
| `/analytics` | `manager` | `AnalyticsPage.jsx` | WMA forecast, waste trend, actual vs booked, ratings, waste logger |
| `/menu` | `manager` | `MenuManagerPage.jsx` | 7-day schedule, preset switcher, add meal, link to dish poll |
| `/users` | `manager` | `ManagerUsersPage.jsx` | Provision, edit, password reset, freeze, delete, CSV import |
| `/inventory` | `manager` | `InventoryPage.jsx` | Stock & ledger, Smart Procurement, 8-pt Hygiene & Allergen Matrix |
| `/executive` | `dean`, `manager` | `ExecutiveDashboardPage.jsx` | Non-PII Overview, Impact Calculator, Before & After, Audit Log |
| *(Fallback)* | Authenticated | `NotFoundPage.jsx` | Safe 404 screen for unknown or multi-segment routes |

### 11.2 Design System, Motion & Accessibility
- **Visual Tokens (`index.css`):** *Fresh Emerald & Warm Stone* — `--pw-bg: #fafaf9`, `--pw-surface: #ffffff`, `--pw-primary: #059669`, `--pw-accent: #d97706`, `--pw-danger: #e11d48`. Fonts: `Inter`, `Plus Jakarta Sans`, `JetBrains Mono`.
- **Status Consistency:** **Emerald** (active, confirmed, resolved, healthy balance ≥ ₹50), **Amber** (closing soon, pending, low balance < ₹50, tie-break), **Rose** (closed/blocked, overdue 7d+, frozen/empty, urgent medical).
- **Motion & Reduced Motion:** GPU-friendly `transform`/`opacity` transitions (`150ms–220ms`, `cubic-bezier(0.22,1,0.36,1)`); `@media (prefers-reduced-motion: reduce)` collapses durations to `0.01ms`.
- **Loading, Error & Empty States:** 8 layout-matched skeletons (`Skeletons.jsx`), `InlineErrorBanner` with retry, `ToastContext` notifications, and plain empty-state copy on every tab.
- **Accessibility Gaps Noted:** `ModalShell` lacks a Tab focus trap and focus restoration on close; `GlassSelect` lacks `aria-activedescendant`; `WalkthroughModal` wraps clickable progress buttons in `aria-hidden="true"`.

### 11.3 Vite Production Build Chunk Breakdown (Verified from `frontend/dist/assets/`)
| Asset Chunk | Size (bytes) | Loading Strategy |
| :--- | :---: | :--- |
| `vendor-charts-*.js` (`recharts` + `d3-*`) | `407,295` | Lazy — `Analytics` & `Executive` only |
| `vendor-scanner-*.js` (`html5-qrcode`) | `375,838` | Lazy — `QR Scanner` fallback / gallery only |
| `vendor-react-*.js` (`react` + `react-dom`) | `223,353` | Eager (initial shell) |
| `index-*.js` (app shell + API + cache) | `111,736` | Eager (initial shell) |
| `index-*.css` (Tailwind v4 + tokens) | `91,760` | Eager |
| `ComplaintsPage-*.js` | `52,138` | Lazy route chunk |
| `ManagerPrepBoard-*.js` | `40,405` | Lazy route chunk |
| `ManagerUsersPage-*.js` | `35,704` | Lazy route chunk |
| `ExecutiveDashboardPage-*.js` | `30,948` | Lazy route chunk |
| `CounterScanner-*.js` | `29,277` | Lazy route chunk |
| `PollsPage-*.js` | `28,718` | Lazy route chunk |
| `DayScholarDashboard-*.js` | `28,042` | Lazy route chunk |
| `SpecialRequestsPage-*.js` | `26,865` | Lazy route chunk |
| `InventoryPage-*.js` | `22,872` | Lazy route chunk |
| `AnalyticsPage-*.js` | `20,796` | Lazy route chunk |
| `MenuManagerPage-*.js` | `19,616` | Lazy route chunk |
| `StudentDashboard-*.js` | `16,997` | Lazy route chunk |
| `vendor-qr-*.js` (`qrcode.react`) | `16,685` | Lazy — QR views/modals only |

*(All remaining route/modal/icon chunks are `< 17 KB` each.)*

---

## 12. External Integrations

| Service / Link | Type | Current State | Honest Notes / Limitations |
| :--- | :--- | :--- | :--- |
| **Neon PostgreSQL (`psycopg` v3)** | Database | **Real / Live** | Hosted in `sin1`; PgBouncer transaction pooling compatible. Automated PITR/backup restore drill not yet configured. |
| **Vercel Services** | Hosting / Edge | **Real / Live** | Hosts Vite SPA + FastAPI serverless function (`sin1`). No cron jobs enabled on Hobby plan. |
| **Odisha FS&CW Portal** (`https://food.odisha.gov.in`) | External Link | **Informational Link Only** | Opens in new tab. Clicking *"Escalate to FS&CW Odisha"* updates PlateWise DB only — **does NOT auto-file** a government ticket. |
| **Emergency Helplines** (`108`, `112`, `104`) | OS Dialer (`tel:`) | **Device Link Only** | Opens phone dialer on mobile devices; no in-app calling. |
| **WhatsApp / SMS / Email** (`wa.me`, `sms:`, `mailto:`) | Click-to-Share | **Simulated / Manual Send** | Pre-fills text in the user's device app; no automated server-side WhatsApp Business, Twilio, or SMTP delivery. |
| **UPI Payment Flow** (`platewise.mess@upi`, `platewise.canteen@upi`) | Manual UTR Review | **Simulated** | Hardcoded static UPI text; **no Razorpay / Stripe / bank webhook** is connected. |
| **Photo / Receipt Uploads** | Client-Side Filename Only | **Simulated** | Stores filenames in text fields (`reference_note` / `description`); **no S3 / Vercel Blob** binary storage exists. |

---

## 13. Reports and Exports

### 13.1 Built-In PDF 1.4 Reports (`GET /api/manager/reports/export-pdf`)
Zero-dependency pure-Python A4 portrait PDF generator ([pdf_reports.py](backend/app/services/pdf_reports.py)) with emerald header bar, KPI boxes, alternating rows, page numbers, `Cache-Control: no-store`, `₹` rendered as `Rs. `, and max `366`-day range (`from_date <= to_date`).

| `report_type` | Allowed Roles | Contents & Key Calculations |
| :--- | :--- | :--- |
| **`executive_summary`** | `manager`, `dean` | **Non-PII** overview: HS/DS counts, served/skipped, waste avoided (`skipped × 0.35 kg`), est. skip savings (`skipped × Rs. 35`), cooked/leftover kg & waste %, verified meal ratings, active/overdue/resolved grievances, donation alerts/plates, inventory/low-stock/expiring `<= 3d`, plus methodology & privacy disclosures. |
| **`meals_polls`** | `manager` only (`403` for `dean`) | Batched `GROUP BY` query (no N+1): scheduled meals table (`DATE`, `SLOT`, `MENU ITEMS`, `EAT`, `SKIP`, `SCANNED`) + Dish Choice Polls results (`DATE`, `SLOT`, `TITLE`, `STATUS`, `VOTES`, `WINNER`). |
| **`canteen_ledger`** | `manager` only | Day Scholar count, total top-ups, canteen spend, shared-scan count, and itemized `canteen_transactions` table with share codes and running balances. |
| **`issues_sla`** | `manager` only | Triggers `auto_escalate_overdue_complaints` first; lists complaint `#ID`, filed date, student name/ID, title, status, and age in days. |

### 13.2 Client-Side CSV Downloads
- **Wallet Statement (`WalletPage.jsx`):** Downloads `platewise-wallet-statement.csv` from loaded `credit_ledger` entries. *(Note: quotes values without spreadsheet formula-injection neutralization.)*
- **Sample Accounts Template (`ImportCsvModal.jsx`):** Downloads `platewise-accounts-template.csv` (`student_id,name,role,phone,initial_password` with 2 sample rows; omits optional `email`, `hostel_block`, `room_no`, `diet_preference`, `initial_balance`).

---

## 14. Testing and Reliability

### 14.1 Automated Backend Test Suite (Actually Executed)
- **Command:** `backend\.venv\Scripts\python.exe -m pytest backend/tests/ -q`
- **Result (December 25, 2026):** **`43 passed, 1 warning in 62.57s`** *(only warning: pre-existing Starlette deprecation notice regarding `httpx` TestClient).*
- **Collected Test Inventory (6 files, 43 tests):**
  - `test_institutional.py` (2): `test_p0_rate_limit_session_revoke_and_direct_topup_guard`, `test_meal_rating_inventory_hygiene_and_dean_rbac`.
  - `test_platewise.py` (36): cutoff success/1s-after/microsecond boundary, idempotency, reversal & spent-credit block, wallet non-negative guard, counter verification, cold-start forecaster, IST/UTC normalization, credit-change immunity, `credit_ledger` immutability, concurrent double-skip/spend/scan, guest pass lifecycle, QR security & emergency walk-in, WMA forecaster math & day tags, auth/RBAC/waste analytics, post-checkin preference lock, UI support endpoints & seed idempotency, disabled register validation, polls/notifications/ties, special requests lifecycle & refund, complaints/Chief Warden/FS&CW, skip reasons/care/charter, medical guide, wallet top-ups, profile/diet prefs, IST standard windows, no-show/transfers/surplus/nudge, poll auto-approve, today-prep unresponsive nudges, SDE4 RBAC/IDOR/QR/indexes/UTC audit, provisioning/Day Scholar/SLA/PDF, manager edit/reset-password/delete, prep summary counts, short pass codes.
  - `test_refactor.py` (2): `test_menu_presets_and_flex_poll_lifecycle`, `test_day_scholar_topup_approval_and_security_guards`.
  - `test_reset_demo.py` (1): `test_reset_demo_dry_run_yes_and_id_login`.
  - `test_student_polish.py` (1): `test_student_polish_weekly_menu_guest_range_notifications_and_diet_sync`.
  - `test_upgrades.py` (1): `test_upgrades_end_to_end`.

### 14.2 Frontend Build, Headless Browser & Live Production Verification
- **Frontend Production Build:** `npm --prefix frontend run build` → `✓ built in 4.94s`, `0` errors. *(No `tsc`/TypeScript or ESLint configured.)*
- **Headless Chrome CDP (`verify_audit_v2.mjs`, isolated SQLite DB):** `12/12` checks returned `titleOk: true`, `noOverflow: true` across desktop (`1440×900`) and mobile (`390×844`), `Console/Runtime errors: []`, and student `/executive` redirected to `/meals`. Screenshots inspected visually confirming `₹0.00` monthly debits, single-line `26 days`, calm engagement empty state, single-row mobile executive header, and unclipped `Capacity` chart label. *(Note: script logged 2 stale-profile `401`s from reusing a persistent Chrome profile across a wiped isolated SQLite DB before `localStorage.clear()` ran on `/login`.)*
- **Live Production Read-Only Smoke Probes (Post-`76b70b8` deploy on `https://platewisemess.vercel.app`):**
  - `GET /health` → `200 {'status': 'ok'}`; `GET /executive` SPA → `200` HTML.
  - `GET /api/executive/overview?range=monthly` (manager) → `200` (auto-migration on Neon Postgres succeeded; `hostel_students: 1`, `day_scholars: 1`, `active_grievances: 0`, `inventory_total_items: 0`, `hygiene_logs_total: 0`).
  - `GET /api/manager/inventory` & `GET /api/executive/audit-logs` → `200` (`len=0`).
  - `GET /api/menu/allergens` → `200` (`['Peanut', 'Dairy', 'Gluten', 'Egg', 'Soy']`).
  - `GET /api/manager/reports/export-pdf?report_type=executive_summary&from_date=2026-11-26&to_date=2026-12-25` → `200` (`6,442` bytes, `%PDF-1.4`).
  - `POST /api/canteen/topup` (day scholar) → `403` (production guard active).
  - `GET /api/executive/overview?range=monthly` (day scholar) → `403`.
  - `POST /api/admin/one-time-reset` → `404`.
  - `vercel logs -q level:error --since 10m` → `recordsReturned: 0`.

### 14.3 Untested Areas & Known Bugs Summary
- **Untested Automatically:** No Playwright/Cypress E2E tests in CI; real device camera torch/autofocus hardware across Android/iOS Safari is not covered by headless tests; high-concurrency load testing on Neon PostgreSQL has not been benchmarked.
- **Known Minor Bugs / Quirks (Verified in Code):**
  1. `CounterScanner.jsx` `isNetErr` regex misses `ApiError('Unable to reach PlateWise server...', 0)`.
  2. `api.js` `createTransfer` / `cancelTransfer` skip cache invalidation for meals/QR bundles; `StudentDashboard.jsx` & `ManagerPrepBoard.jsx` background refreshes omit `force: true`; cached GET helpers don't forward `opts.signal`.
  3. `AnalyticsPage.jsx` displays `1 → 1 plates` singular/plural nit; weekend breakfast end hardcoded `09:30`; mobile `Apply to Prep` omits toast; `leftover_kg > cooked_kg` unchecked client-side.
  4. `ImpactCalculatorSection.jsx` mixes `0.45 kg` (`plateWeightKg`) and `0.35 kg` (`unclaimedWasteKg`) between badge and chart, and applies `optOutPct` to `100%` capacity.
  5. `ComplaintsPage.jsx` never calls `URL.revokeObjectURL` on photo previews; parent Refresh skips child tabs (`WelfareCareSection`, `StrictCharterSection`).
  6. `PollsPage.jsx` computes `upcomingStudentPolls` without rendering them; `weekly_swap` defaults to `4h` if window chip isn't changed; `inferDietTag` defaults untagged unknown dishes to `veg`.
  7. `MenuManagerPage.jsx` labels `"Options (2–4)"` with 3 fixed inputs; `"Manage Poll Slot"` always opens create modal; `updateMeal` runs before `createPoll`.
  8. `ManagerUsersPage.jsx` hides `Delete Account` and `Reset Pending` below `xl:` breakpoint and omits `Dean` filter pill; create user omits 72-byte UTF-8 check; `provision_student_account` / `import_users_csv` skip `admin_audit_logs`.
  9. `DonateFoodModal.jsx` omits UI input for `handoverNote` and does not require `foodSafetyChecked`; `InventoryPage.jsx` omits UI input for `per_plate_qty` and Edit/Delete controls; all 8 hygiene checkboxes default `true`.
  10. `AuthContext.jsx` `logout` wrapper drops notice string; Manager `escalation_settings.notify_*` toggles aren't enforced server-side. *(Dean institutional `AccountModal` labels, server-side `dean_notification_preferences` toggles, and `NotificationBell` `confirmClear` reset on close have been resolved.)*
  11. `DayScholarDashboard.jsx` nests remove-screenshot `<button>` inside `<label>`, caps visible pending top-ups at 3, uses rose styling on unknown `tx_type`, and has `step="1"` blocking decimals.
  12. `WalletPage.jsx` CSV lacks formula-injection guard and `MealQrModal.jsx` omits transferred/ended labels.
  13. **Minor constant drift:** `rescue.py` uses `0.30 kg` per no-show while `manager.py`/`institutional.py`/`pdf_reports.py` use `0.35 kg` per skipped meal.

---

## 15. Known Limitations and Future Roadmap

### 15.1 Status Categorization

| Category | Modules / Capabilities |
| :--- | :--- |
| **Implemented (Verified Working)** | Auth (ID/email, bcrypt, JWT `typ`/`tv`, forced password reset, logout-all, rate limiter), strict 4-role RBAC & route guards, 4-day My Meals + Bulk Skip + Weekly Menu presets, append-only `credit_ledger` & `canteen_transactions` & `admin_audit_logs`, Guest Passes (`GP-`), Meal Transfers (`MT-`), Day Scholar QR/Freeze/Rotate/Share (`CP-`/`CS-`), continuous dual-engine QR Scanner + manual fallback, Dish Polls (nightly + flex + tie/zero-vote), Special Meal Requests + auto-refund, Complaints + 7-day SLA + Care + Charter, Prep Board + outreach cooldown, WMA Forecast + Waste Log, CSV user import, Ingredient Inventory + Smart Procurement (estimates) + Hygiene Logs, Meal Ratings (check-in gated), Dean `/executive` view (non-PII), 4 PDF 1.4 exports, `scripts/reset_demo.py`. |
| **Partially Implemented / Simulated** | Manual UTR top-up verification (static demo UPI IDs, no gateway webhook); click-to-share SMS/WhatsApp/email/`tel:` (no automated outbound API); filename-only photo/receipt attachments (no cloud storage); `Apply to Prep` no-show buffer toggle (React state only); Impact Calculator (client-side simulation with minor weight-constant mismatch); Before/After table (illustrative); keyword-derived allergens; `notify_*` preference toggles (saved but not enforced by `notify_role`); FS&CW Odisha escalation link (external portal, no govt API submission); in-memory rate limiter (single-instance); `PLATEWISE_ONETIME_RESET_TOKEN` leftover env var (route returns `404`). |
| **Future Development (P3 — Not Built)** | Razorpay / Campus UPI Intent signed payment webhooks; automated WhatsApp Business / SMS / email dispatch; Vercel Cron scheduled maintenance (`/api/cron/maintenance`); cloud object storage (Vercel Blob / S3) for evidence & hygiene photos; Upstash Redis distributed rate limiting; automated Neon backup/restore drills; IndexedDB offline-first QR scan queue; multi-hostel / multi-campus tenancy (`hostel_id`); separate `kitchen_staff` and `warden` RBAC roles; academic calendar auto-sync; RFID/biometric hardware integration; vendor-verified nutritional/kcal & allergen data; Odia/Hindi/English localization; ESLint + TypeScript/Playwright CI pipeline; batched low-stock notification digest. |

### 15.2 Required Institutional Decisions Before Campus Rollout
1. Confirm official mess contract plate costs, skip rebate amounts, and guest pass rates (vs. defaults `₹30/45/20/45` and `₹45/60/30/60`).
2. Confirm cutoff windows, weekend Breakfast hours (`8:00–10:00 AM`), monthly rebate cap / minimum attendance, and `₹50` Day Scholar low-balance threshold.
3. Supply official Chief Warden, Deputy Warden, and Campus Emergency Doctor contacts and confirm 24h first-response / 7-day SLA policy.
4. Decide whether no-shows stay awareness-only or trigger counseling alerts at a threshold.
5. Approve semester-end wallet settlement/refund rules, partner NGO list, and food-safety handover protocols.
6. Set `VITE_SHOW_DEMO_LOGIN=false`, remove demo accounts, rotate `PLATEWISE_SECRET_KEY`, and delete unused `PLATEWISE_ONETIME_RESET_TOKEN` from Vercel Dashboard.

---

## 16. Final Feature Matrix

| Feature | User Role | Status | Description | Related Module |
| :--- | :--- | :--- | :--- | :--- |
| ID/Email Login & Role Tabs | All | Implemented | Bcrypt + JWT login with role mismatch hints & rate limit | `LoginPage.jsx`, `routers/auth.py` |
| Demo Accounts Switcher | Public (Demo) | Simulated / Env-Gated | 1-click form-fill for 3 demo roles (`VITE_SHOW_DEMO_LOGIN=true`) | `LoginPage.jsx` |
| Forced Password Reset | All | Implemented | Blocks dashboards while `must_change_password=true` | `SetNewPasswordPage.jsx` |
| Role Route Guards & 404 | All | Implemented | Immediate redirect on cross-role URLs + backend `401`/`403` | `useAppRoute.js`, `auth.py` |
| Notification Bell & Nudges | All | Implemented | Filters, mark-all/clear-all, inline student meal actions | `NotificationBell.jsx`, `community.py` |
| Account Settings & Diet Sync | All | Implemented | Contact/diet prefs syncing to Prep Board + manager ops config | `AccountModal.jsx`, `routers/auth.py` |
| My Meals (4-Day Eat/Skip) | `student` | Implemented | Default Eating, IST cutoffs, optimistic toggle, skip reasons | `StudentDashboard.jsx`, `ledger.py` |
| Bulk Skip ("Going Home") | `student` | Implemented | Atomic multi-meal range skip with credit preview | `BulkSkipModal.jsx`, `ledger.py` |
| Weekly Menu Routine | `student` | Implemented | Mon–Sun table/cards, mode previews, poll popover | `WeeklyMenuPage.jsx`, `menu_presets.py` |
| My Meal QR & `PM-` Code | `student` | Implemented | Compact HMAC code + JWT QR for counter entry | `StudentMyQrView.jsx`, `auth.py` |
| Meal Transfer (`MT-`) | `student` | Implemented | Post-cutoff zero-cost peer pass transfer & cancel | `TransferMealModal.jsx`, `rescue.py` |
| Student Meal Ratings | `student` (`manager`/`dean` view) | Implemented | Check-in-gated 1–5★ + 6 categories, anonymous aggregates | `RateMealModal.jsx`, `institutional.py` |
| Wallet & CSV Statement | `student` | Implemented | Immutable `credit_ledger`, monthly tiles, CSV download | `WalletPage.jsx`, `ledger.py` |
| Add Balance Top-Up Request | `student`, `day_scholar` | Simulated Review | Manual UTR/cash/bank submission pending manager approval | `AddBalanceModal.jsx`, `topups.py` |
| Guest Pass (`GP-`) Range | `student` | Implemented | 1–7d slot range, qty 1–3, pre-cutoff full refund | `GuestPassModal.jsx`, `student.py` |
| No-Show Awareness Stats | `student` | Implemented | Non-punitive monthly missed-meal count (`0.30 kg` est.) | `rescue.py`, `WalletPage.jsx` |
| Dish Choice Polls | `student`, `manager` | Implemented | Nightly + flex/swap slots, tie-break, auto/manual winner | `PollsPage.jsx`, `polls.py` |
| Special Meal Requests | `student`, `manager` | Implemented | Quote → pay → prep or auto-refund with reason | `SpecialRequestsPage.jsx`, `special_requests.py` |
| Complaints & 7-Day SLA | `student`, `manager` | Implemented (Ext. Link) | Student-owned resolve + rating, 7d auto-escalation | `ComplaintsPage.jsx`, `complaints.py` |
| Care & Emergency Doctor Guide | `student`, `manager` | Implemented | Sick diet, shortage comp, `108`/`112`/`104`, red flags | `WelfareCareSection.jsx`, `welfare.py` |
| Strict Mess Charter & Skip Stats | `student`, `manager` | Implemented | `PW-01`–`PW-04` rules + manager skip-reason chart | `StrictCharterSection.jsx`, `welfare.py` |
| Canteen QR Pass (`CP-`) | `day_scholar` | Implemented | Balance status, freeze/unfreeze, rotating QR version | `DayScholarDashboard.jsx`, `canteen.py` |
| Shared Canteen Pass (`CS-`) | `day_scholar` | Implemented | Time-limited, spend-capped, revocable friend pass | `DayScholarDashboard.jsx`, `canteen.py` |
| Canteen Transactions | `day_scholar` | Implemented | Append-only `canteen_transactions` ledger | `DayScholarDashboard.jsx`, `canteen.py` |
| Kitchen Prep Board & Outreach | `manager` | Implemented | Unified headcounts, dietary chips, 30m nudge cooldown | `ManagerPrepBoard.jsx`, `confirmations.py` |
| Donate Food & Surplus Pool | `manager` | Implemented (Share Link) | Serving-gated rescue alerts, safety checkbox, WhatsApp share | `DonateFoodModal.jsx`, `rescue.py` |
| Counter QR Scanner | `manager` | Implemented | `BarcodeDetector` + `html5-qrcode`, manual code, quick-deduct | `CounterScanner.jsx`, `checkin.py` |
| Top-Up Approvals Queue | `manager` | Implemented | Approve/decline with preset reasons & audit stamp | `ManagerTopupsSection.jsx`, `topups.py` |
| Forecast & Waste Analytics | `manager` | Partial (Buffer Client-Only) | WMA forecast, waste trend, actual vs booked, waste logger | `AnalyticsPage.jsx`, `forecast.py` |
| Menu Schedule & Presets | `manager` | Implemented | Regular/Exam/Festive presets, add meal, link to poll | `MenuManagerPage.jsx`, `menu_presets.py` |
| Accounts & CSV Bulk Import | `manager` | Implemented | Provision, edit, reset PW, freeze, delete, CSV import | `ManagerUsersPage.jsx`, `canteen.py` |
| Ingredient Inventory & Ledger | `manager` | Implemented | Starter catalog, stock tx ledger, low-stock/expiry alerts | `InventoryPage.jsx`, `institutional.py` |
| Smart Procurement Suggestions | `manager` | Implemented (Estimates) | WMA plates × `per_plate_qty` minus stock (`1d`/`3d`/`7d`) | `InventoryPage.jsx`, `institutional.py` |
| Food Safety & Allergens | `manager` (`student` API) | Implemented (Keyword Aid) | 8-point shift checklist + Regular allergen matrix | `InventoryPage.jsx`, `institutional.py` |
| Executive Dashboard (Dean) | `dean`, `manager` | Implemented | Read-only non-PII KPIs, engagement, block comparison | `ExecutiveDashboardPage.jsx`, `institutional.py` |
| Impact Calculator | `dean`, `manager` | Simulated | Interactive ROI/waste scenario sliders | `ImpactCalculatorSection.jsx` |
| Before & After Comparison | `dean`, `manager` | Illustrative | 8-row traditional vs PlateWise capability table | `BeforeAfterSection.jsx` |
| 7-Step Product Walkthrough | `dean`, `manager` | Implemented | Guided tour modal with role-aware jump links | `WalkthroughModal.jsx` |
| Admin Audit Log Viewer | `dean`, `manager` | Implemented | Append-only governance log (`limit=40` in UI) | `ExecutiveDashboardPage.jsx`, `audit.py` |
| PDF Report Exports (4 Types) | `manager`, `dean` (1) | Implemented | Zero-dependency A4 PDF 1.4 exports | `ExportPdfModal.jsx`, `pdf_reports.py` |
| Reset & Demo Seed CLI | Operator CLI | Implemented | Explicit `--yes` clean reset & 3-account seed | `scripts/reset_demo.py` |

---

## 17. Change History (vs. `PLATEWISE_DEAN_REVIEW.md` v1.0)

| Area | Previous State (`v1.0` / `0113158`) | Current Verified State (`v2.0` / `76b70b8`) |
| :--- | :--- | :--- |
| **Database Schema** | `22` tables (`ck_users_role` = 3 roles) | **`27` tables** (`+admin_audit_logs`, `meal_ratings`, `ingredients`, `inventory_transactions`, `hygiene_logs`; `ck_users_role` includes `'dean'`; new columns `meals.allergens`, `surplus_alerts.food_safety_checked`/`handover_note`, `complaints.resolution_rating`). |
| **Correction from v1.0** | v1.0 stated `canteen_transactions` guarded `before_update` only | Verified code guards **both** `before_update` **and** `before_delete` on `credit_ledger`, `canteen_transactions`, and `admin_audit_logs`. |
| **Routers / Services / Routes** | 9 routers, 13 services | **10 routers (+ `/health`), 15 services, 105 FastAPI routes** (`app.routers.institutional` added). |
| **Security Hardening** | No login rate limiter; open `/api/canteen/topup`; freeze/reset didn't revoke JWTs | Added in-memory login rate limiter (`429`), `ALLOW_DIRECT_CANTEEN_TOPUP` (`403` on `VERCEL`), and `token_version` bump on freeze/reset (`401`). |
| **New Institutional Modules** | None | Added `/executive` (`dean` role), Impact Calculator, Before/After, Walkthrough, Meal Ratings, `/inventory` (stock, procurement, 8-pt hygiene, allergen matrix), Audit Log, and `executive_summary` PDF. |
| **Existing Feature Upgrades** | N+1 PDF `meals_polls`; UTC month count; missing `is_poll_slot`; unrendered `dietary_counts`; mobile `Delete` button | Batched `GROUP BY` PDF export; IST month boundary; `is_poll_slot` exposed; live `dietary_counts` chips + cooking formula note; Analytics actual-vs-booked + waste-by-slot; Wallet monthly strip + CSV export; Complaint `resolution_rating` + `(External)` label; mobile `Freeze`/`Unfreeze`. |
| **Removed / Deprecated** | Temporary `/api/admin/one-time-reset` endpoint (removed in `0113158`) | Confirmed returning `404` on live production (legacy `PLATEWISE_ONETIME_RESET_TOKEN` env var still awaits dashboard cleanup). |
| **Tests** | `41 passed` | **`43 passed, 1 warning`** (added `test_institutional.py`, updated 2 JWT revocation assertions). |

---

## 18. Final Project Summary

**What PlateWise Currently Does:** PlateWise delivers a cohesive, full-stack, mobile-first web platform uniting **Hostel Students**, **Day Scholars**, **Mess Managers / Kitchen Operators**, and **Dean / Principal Leadership** around one PostgreSQL ledger and one authoritative `Asia/Kolkata` server clock.

**Problems It Solves:** Eliminates guesswork headcounts (via pre-cutoff opt-outs, default `Eating` clarity, live dietary counts, and 4-week WMA forecasting), blocks ghost opt-outs and duplicate QR screenshots (via HMAC short codes, signed JWTs, QR rotation, and row-level locking), replaces opaque paper fee adjustments (via integer-paise append-only ledgers), institutionalizes student accountability (via Dish Polls, verified meal ratings, and 7-day SLA grievance escalation), rescues excess food (via post-cutoff transfers and `Donate Food`), and equips leadership with non-PII oversight and PDF exports.

**What Makes It Valuable:** Unlike mockup-only college demos, PlateWise enforces real database constraints, ACID concurrency locking, automated backend verification (`43/43` pytest tests), lean code-split production bundles, honest simulation labels, and explicit privacy boundaries between operational staff and executive viewers.

**Current Demonstration Capabilities:** Live on [https://platewisemess.vercel.app](https://platewisemess.vercel.app) with a clean, pre-reset database (`HS-DEMO-01`, `DS-DEMO-01`, `MGR-DEMO-01`, `₹500.00` each, 28 Odisha Regular Menu slots, zero noise records), `VITE_SHOW_DEMO_LOGIN=true` segmented demo switcher, and a built-in 7-step `Walkthrough`.

**Required for Full Campus Deployment:** Real payment gateway webhooks (Razorpay/UPI Intent), cloud object storage (Vercel Blob/S3) for attachments, automated outbound WhatsApp/SMS/email alerts, Upstash Redis distributed rate limiting, Vercel Cron maintenance scheduling, automated Neon backup/restore drills, institutional policy sign-off on rates/SLAs/no-shows/settlements, official `dean` / Warden / Doctor account provisioning, `PLATEWISE_SECRET_KEY` rotation, and disabling `VITE_SHOW_DEMO_LOGIN=false`.

---

## 19. Final Release Addendum (`v2.1` — December 25, 2026)

Final state deployed live at [https://platewisemess.vercel.app](https://platewisemess.vercel.app) (`800a213` / final closeout commit):
- **Unique Non-Repeatable 4-Digit Pass Codes (`pass_codes.py`, `issued_pass_codes`):** CSPRNG 4-digit codes (`0000`–`9999`) for Hostel Meal passes, Guest passes, Meal Transfers, Day Scholar Canteen passes, and Shared Canteen passes. Unique among all active passes (nullable unique `active_code`) and avoids codes used within the last 90 days. Used/revoked/rotated codes retire permanently; Day Scholar codes auto-rotate after every scan (next code is never returned to the manager).
- **Auto-Attendance & Auto-Updated Monthly Billing (`billing.py`, `monthly_bills`):** Counter scan marks `MealCheckin` + explicit `MealPreference.status='eating'`, retires the 4-digit code, updates wallet/canteen ledgers atomically, displays `Ate · HH:MM` / `Used — Retired`, and refreshes `monthly_bills` in the same transaction. Missed-meal counts exclude meals prior to `user.created_at` so Wallet banners and Monthly Bills match consistently. Past IST months auto-finalize in the background maintenance loop. Exposed via `GET /api/wallet/monthly-bills`, `GET /api/canteen/monthly-bills`, and `GET /api/manager/monthly-bills` + `POST /api/manager/monthly-bills/generate` (`ManagerMonthlyBillsPanel.jsx`).
- **Dean Settings Upgrade & Custom Date Range (`deanPrefs.js`, `dean_notification_preferences`):** Institutional Dean profile (no student labels), device-local dashboard preferences, server-synced non-PII alert preferences (`GET`/`PATCH /api/executive/notification-preferences`), custom IST date range on `GET /api/executive/overview`, PII-redacted Dean audit logs, modal focus trapping, and strict read-only RBAC (`403` on manager billing/mutation routes).
- **Student ID Format & Privacy-Safe Campus Seed (`scripts/seed_realistic_campus.py`):** ID placeholders and CSV templates updated to `BCA25-XX`, `BCS25-XX`, and `BBA25-XX`. Live demo DB holds **28 accounts** (`11` Hostel Students, `15` Day Scholars, `1` Manager, `1` Dean — `4` demo logins + `24` synthetic reference-format students using placeholder `+91 90000 xxxxx` numbers and `@campus.platewise.demo` emails, zero real personal/parent contacts), **15 pantry ingredients stocked for 7 days** (`2` low stock, `3` expiring soon), **5 hygiene logs** (`4` passed), **5 logged meal waste entries** (`88.5 kg` cooked / `5.95 kg` leftover / `6.7%` waste), **1 completed NGO food donation alert** (`8` plates distributed), **6 meal ratings** (`4.33★` avg), **1 resolved grievance** (`5.0★`) + `2` active (`0` overdue), **1 live Dish Poll** (`6` votes), **2 special requests**, **4 top-up requests**, **4 canteen scans**, and **26 synced `2026-12` monthly bills**.
- **Final Verification Summary:** `pytest backend/tests/ -q` → **`45 passed, 1 warning`**; `npm --prefix frontend run build` → **`✓ built in 4.10s`**; Vercel production logs (`level:error`) → **`0` errors**.
