# 🛠️ LifeAdmin (`Lia`) — V1 Implementation Plan

> **Code Repository:** `/Users/siddharthapal/Code/Lia`  
> **Target Market:** Canada (initial controlled beta: **10–20 households**)  
> **Cadence:** Solo developer side project (~12–15 hours/week)  
> **Build Strategy (PRD §14):**
> 1. **Prove the email-to-obligation engine first** (do not polish the dashboard before extraction is accurate).
> 2. **Build the central obligation management experience** (shared underlying `Obligation` model).
> 3. **Layer household collaboration on a privacy-first foundation** (RLS & audit logging from Sprint 1).
> 4. **Polish UX, enforce all 10 Beta Release Criteria, and launch controlled beta.**

---

## ⏱️ Sprint & Epic Roadmap (12 Weeks to Controlled Beta)

| Sprint | Weeks | PRD Epics | Focus & Deliverable |
|--------|-------|-----------|---------------------|
| **Sprint 1** | Wks 1–2 | **Epic 1** (Foundation) | Monorepo in `/Users/siddharthapal/Code/Lia`, Supabase 17-table schema + RLS, Auth, Household foundation |
| **Sprint 2** | Wks 3–4 | **Epic 2** (Gmail & Senders) | Separate Gmail OAuth, Stage 1 Metadata-Only Sender Discovery, Backend-Enforced Approval Gate, Sync |
| **Sprint 3** | Wks 5–6 | **Epic 3** (Email Intelligence) | AI extraction across 12 categories, deterministic field validation, hybrid confidence, dedup & change detection |
| **Sprint 4** | Wks 7–8 | **Epic 4 & 5A** (Obligations + Core UI) | Central Obligation engine (Task/Event/Bill/Renewal), Home Dashboard, Important Emails, Review Queue |
| **Sprint 5** | Wks 9–10 | **Epic 5B & 6** (Calendar/Views + Household) | Internal Calendar (M/W/D + deadline markers), Tasks, Bills & Renewals, Household invites & explicit sharing |
| **Sprint 6** | Wks 11–12 | **Epic 7, 8 & 9** (Notify, Privacy & Beta) | APNs/FCM push + in-app + email alerts, Settings/Privacy/Deletion, 10 Beta Criteria QA, 10–20 beta households |

---

## 🏁 Pre-Sprint Setup Checklist (2–3 hours)

- [ ] Initialize monorepo folders in `/Users/siddharthapal/Code/Lia` (`apps/mobile`, `services/api`, `supabase`, `packages/contracts`)
- [ ] Create Supabase project (dev + prod) and enable Auth + Vault
- [ ] Create Google Cloud project → enable **Gmail API** + **Cloud Pub/Sub** → configure OAuth consent screen (Test mode allows up to 100 test users for beta)
- [ ] Create **Gemini API key** (Google AI Studio — paid tier for zero-retention terms)
- [ ] Create Railway project (FastAPI + Worker + Redis)
- [ ] Create Expo account + Apple Developer (\$99/yr) + Google Play Developer (\$25 one-time)
- [ ] Create Resend account (for household invites & optional email reminders)
- [ ] Create Sentry + PostHog projects (free tier)
- [ ] Begin researching **Google Restricted Scope Verification & CASA Tier 2** early so there are no surprises post-beta

---

## 🗓️ Sprint 1 — Project Foundation (Weeks 1–2 | Epic 1)
> **Deliverable:** Secure monorepo foundation in `/Users/siddharthapal/Code/Lia` with database, RLS, auth, and household skeleton.

### Tasks
- [ ] Scaffold Expo TypeScript app in `/Users/siddharthapal/Code/Lia/apps/mobile` (Expo Router + NativeWind + TanStack Query + Zustand)
- [ ] Scaffold FastAPI + worker app in `/Users/siddharthapal/Code/Lia/services/api` (Pydantic v2, pytest, Sentry)
- [ ] Write & apply `supabase/migrations/001_initial_schema.sql` (all 17 core PRD entities + indexes)
- [ ] Write & test **PostgreSQL RLS policies** enforcing strict tenant isolation (private by default, shared only via `sharing_permissions`)
- [ ] Implement Auth: Email/password + Google Sign-In *(explicitly separate from Gmail mailbox OAuth)*
- [ ] Implement User Profile (`/v1/me` — timezone default `America/Toronto`, currency `CAD`) & Household creation (`/v1/households`)
- [ ] Build JWT authorization middleware + `audit_logs` helper in FastAPI
- [ ] Configure dev & prod environment variables + Railway deployment pipeline

---

## 🗓️ Sprint 2 — Gmail Integration & Sender Discovery (Weeks 3–4 | Epic 2)
> **Deliverable:** Users can connect Gmail separately from sign-in, discover senders via metadata-only scan, and approve/exclude senders with hard backend enforcement.

### Tasks
- [ ] Implement separate Gmail OAuth 2.0 flow (`/v1/gmail/oauth/start`, `/callback`, encrypted token storage & auto-refresh)
- [ ] Implement **Stage 1: Sender Discovery** (`/v1/senders/discover`):
  - Fetch `format=METADATA` only (last 90 days / capped message count)
  - Group by normalized sender email + display name, message count, latest message date
  - Heuristic category suggestions (domain/header rules — zero email bodies sent to AI)
- [ ] Build Sender Permission APIs (`GET/POST /v1/senders`, `PATCH /v1/senders/:id/permission`) with `audit_logs` on every change
- [ ] Implement **Stage 2: Backend-Enforced Sender Gate**:
  - Before fetching any email body, verify `sender_permissions.status == 'approved'`
  - Unapproved/excluded messages logged as `skipped_unapproved` — never fetch body, never call LLM
- [ ] Implement initial sync + incremental sync via `gmail_history_id`
- [ ] Configure Gmail Push Notifications (Cloud Pub/Sub webhook) + 15-minute idempotent polling fallback
- [ ] Implement Gmail disconnect (`DELETE /v1/gmail/disconnect`) that revokes tokens and halts sync immediately
- [ ] Build Onboarding screens in mobile app (Welcome → Household Setup → Gmail Connection Disclosure → Sender Discovery → Preferences)

---

## 🗓️ Sprint 3 — AI Email Intelligence Engine (Weeks 5–6 | Epic 3)
> **Deliverable:** Approved emails are reliably converted into structured extractions with hybrid confidence, deduplication, and change detection.

### Tasks
- [ ] Build email HTML-to-clean-text parser (strip trackers/signatures, truncate >50KB, keep in-memory only)
- [ ] Design strict JSON extraction schema covering all **12 PRD categories** and **10 extraction types** (appointment, school, bill, subscription, insurance, travel, delivery, return, government, home service)
- [ ] Implement Gemini Flash extraction service + GPT-4o-mini fallback
- [ ] Implement **Deterministic Field Validator** (ISO date/timezone validation, relative date resolution using `received_at`, CAD/currency & numeric amount validation, required-field checks)
- [ ] Implement **Hybrid Confidence Engine** (combine validation completeness + sender history + LLM certainty → `high` / `medium` / `low` tiers)
- [ ] Implement **Duplicate & Change Detection** (`new`, `update`, `cancel`, `complete`, `duplicate`, `info_only`):
  - Match by `gmail_thread_id`, `booking_ref`/`account_ref`, or `provider_name` + `type` + date window
  - Example: Dentist reschedule updates existing `event_details` instead of creating a duplicate
- [ ] Persist `email_processing_records`, `extracted_information`, and `obligation_sources` (link multiple emails to one obligation)
- [ ] **Build 50-Email Canadian Test Corpus** (Hydro/Bell/Rogers bills, Ontario/Canadian school notices, dentist/doctor reschedules, insurance renewals, Amazon returns, CRA/Service Canada notices, newsletters/noise) → run automated precision/recall tests in `pytest`

---

## 🗓️ Sprint 4 — Obligation Engine & Core Pages (Weeks 7–8 | Epic 4 & Epic 5A)
> **Deliverable:** Central `Obligation` lifecycle works end-to-end; users can view Dashboard, Important Emails, and Needs Review queue on mobile.

### Tasks
- [ ] Implement Obligation Engine service (`/v1/obligations` CRUD):
  - Materialize `task_details`, `event_details`, `bill_details`, `renewal_details` from high-confidence extractions or manual input
  - Enforce V1 rules: bills do NOT auto-create tasks; deadlines do NOT duplicate `CalendarEvent` records; `overdue` is system-calculated in user timezone
  - Status transitions (`pending`, `in_progress`, `completed`, `paid`, `handled`, `dismissed`, `cancelled`)
  - Recurring renewal handling without duplicating underlying renewal definition
- [ ] Implement Review Queue endpoints (`/v1/review-queue`, `confirm`, `correct`, `dismiss`) — dismissed items never reappear as new
- [ ] Build **Mobile Navigation** (simplified bottom tabs: Home, Calendar, Tasks, Bills, More/Settings + drawer/stack for Important Emails, Household, Notifications)
- [ ] Build **Page 2 — Home Dashboard**: 6 sections (Upcoming Events, Tasks & Actions, Upcoming Deadlines, Bills & Renewals, Needs Review, Recently Discovered) with empty states, chronological order, overdue priority, household member filter, and zero duplicate underlying records
- [ ] Build **Page 3 — Important Emails**: category grouping, AI summary, extracted details, confirm/correct/dismiss/create task or event/open original Gmail message

---

## 🗓️ Sprint 5 — Calendar, Tasks, Bills & Household Collaboration (Weeks 9–10 | Epic 5B & Epic 6)
> **Deliverable:** All obligation views complete; two or more household members can safely share and assign responsibilities with strict privacy isolation.

### Tasks
- [ ] Build **Page 4 — Internal Calendar**: Monthly, Weekly, and Daily views displaying both Scheduled Events and Obligation Deadline markers (linked to existing obligation, no duplicates)
- [ ] Build **Page 5 — Tasks & Obligations**: All, My tasks, Shared, Upcoming, Overdue, Completed views; create/edit/assign/reassign/complete/dismiss/notes
- [ ] Build **Page 6 — Bills & Renewals**: Upcoming payments, Overdue, Paid/completed, Upcoming renewals, Recurring; edit amount/due date, mark paid/handled, set reminder, assign responsibility
- [ ] Build **Page 7 — Household Management**:
  - Invite members by email (Resend), accept/reject invitations, remove members, manage roles (`owner`, `member`)
  - Explicit item-level sharing UI (`Private` ↔ `Shared with Household`) backed by `sharing_permissions`
  - Task assignment & reassignment with audit log entries
- [ ] Write automated **Tenant Isolation Integration Tests**: verify User B in the same household CANNOT retrieve User A's private `email_connections`, `email_messages`, or unshared `obligations`

---

## 🗓️ Sprint 6 — Notifications, Settings/Privacy & Controlled Beta (Weeks 11–12 | Epic 7, 8 & 9)
> **Deliverable:** Reliable reminders across timezones, full privacy/deletion controls, and controlled beta launch to 10–20 Canadian households.

### Tasks
- [ ] Build **Page 8 — Notifications**:
  - Integrate Expo Push Notifications (APNs for iOS + FCM for Android), device token registration, refresh & invalidation
  - Build reminder scheduler worker supporting: on due date, 1d before, 2d before, 1w before, custom — evaluated in user timezone
  - Implement in-app notification feed + optional email notifications (Resend)
  - Enforce deduplication (`dedup_key`) and auto-cancellation when obligations are completed or cancelled
  - Implement notification deep linking (`lia://obligations/{id}`) and test in foreground, background, and killed app states
- [ ] Build **Page 9 — Settings & Privacy**:
  - Account profile, timezone, Gmail status/reconnect/disconnect
  - Full Sender Management (approved, excluded, add/remove, category, new sender suggestions)
  - Privacy disclosures, AI processing explanation, data export (`GET /v1/privacy/export`), and full account/data deletion (`DELETE /v1/account`)
- [ ] Execute **Epic 9 QA & Beta Testing** across test Gmail accounts (reschedules, cancellations, duplicates, sync failures, disconnection, deletion, household privacy)
- [ ] Ship iOS build via **TestFlight** and Android build via **Google Play Internal/Closed Testing**
- [ ] Onboard **10–20 Canadian beta households**, track PRD §12 metrics in PostHog, and calibrate confidence thresholds

---

## ✅ Hard Gate: 10 Beta Release Criteria (PRD §13)

Do **not** invite external beta households until all 10 pass:

- [ ] **1.** Gmail connection and disconnection work reliably
- [ ] **2.** Sender selection is enforced on the backend (not just UI)
- [ ] **3.** Unselected email bodies are never retrieved for or sent to AI processing
- [ ] **4.** High-confidence extraction is demonstrably accurate on the 50-email representative test corpus
- [ ] **5.** Uncertain (medium-confidence) information routes cleanly into the Needs Review queue
- [ ] **6.** Duplicate and updated/cancelled appointments update existing obligations instead of duplicating
- [ ] **7.** Reminders fire accurately across Canadian timezones and cancel upon completion
- [ ] **8.** Private household information cannot be accessed by other household members (proven by RLS tests)
- [ ] **9.** Account deletion and Gmail disconnection cleanly halt sync and honor retention/deletion rules
- [ ] **10.** Google Restricted Scope verification & CASA Tier 2 plan/requirements are documented and initiated

---

## 💻 Local Development Setup (`/Users/siddharthapal/Code/Lia`)

```bash
cd /Users/siddharthapal/Code/Lia

# 1. Initialize Mobile App (React Native + Expo)
mkdir -p apps services packages supabase/migrations
npx create-expo-app@latest apps/mobile --template tabs

# 2. Initialize FastAPI Backend
mkdir -p services/api/app services/api/tests
cd services/api
python3 -m venv .venv && source .venv/bin/activate
pip install fastapi uvicorn pydantic-settings supabase google-auth google-api-python-client google-genai resend sentry-sdk pytest httpx

# 3. Run Backend Locally
uvicorn app.main:app --reload --port 8000

# 4. Run Mobile App Locally (new terminal)
cd /Users/siddharthapal/Code/Lia/apps/mobile
npx expo start
```

### Environment Variables
```bash
# services/api/.env
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_JWT_SECRET=
TOKEN_ENCRYPTION_KEY=              # 32-byte base64 key for AES-256-GCM
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_PUBSUB_TOPIC=
GEMINI_API_KEY=
OPENAI_API_KEY=                    # Fallback LLM
RESEND_API_KEY=
SENTRY_DSN=

# apps/mobile/.env
EXPO_PUBLIC_API_URL=http://localhost:8000/v1
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_ANON_KEY=
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=
```

---

## ⚠️ Key V1 Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| **Google CASA Tier 2 verification delay/cost** | High | High | Stay in Google OAuth Test mode (≤100 users) for controlled beta; begin CASA prep during Sprint 4 |
| **Extraction errors / duplicate obligations** | Medium | High | Build the 50-email Canadian corpus in Sprint 3; use hybrid deterministic+LLM confidence; route medium confidence to Review Queue |
| **Cross-household privacy leak** | Low | Critical | Enforce PostgreSQL RLS on all 17 tables + automated cross-tenant pytest suite in Sprint 1 & Sprint 5 |
| **Gmail token expiry / Pub/Sub watch expiry (7 days)** | High | Medium | Auto-refresh OAuth tokens + daily cron job to renew Gmail `watch()` before 7-day expiry + 15-min polling fallback |
| **Scope creep (Outlook, Plaid, Web app)** | Medium | High | Strictly enforce PRD §10 Exclusions until controlled beta validates the core Gmail → Obligation engine |
