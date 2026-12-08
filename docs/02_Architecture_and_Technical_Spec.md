# 🏗️ LifeAdmin (`Lia`) — Architecture & Technical Specification (V1 PRD)

> **Code Repository:** `/Users/siddharthapal/Code/Lia`  
> **Market:** Canada initially (`CAD` default, Canadian timezones, PIPEDA-aware privacy)  
> **Platform:** Mobile app-only (iOS & Android via React Native + Expo, TypeScript)  
> **Email Provider (V1):** Gmail only *(no Outlook, no Plaid/banking connections, no external calendar sync in V1)*  
> **Stack Philosophy:** Lean, privacy-first, solo-developer-friendly. Enforce privacy, sender permissions, and household tenant isolation at the backend/database layer.

---

## 📁 Monorepo Structure (`/Users/siddharthapal/Code/Lia`)

```text
/Users/siddharthapal/Code/Lia
├── apps/
│   └── mobile/                  # React Native + Expo (iOS & Android)
│       ├── app/                 # Expo Router screens (9 PRD pages + modals)
│       ├── components/          # Shared UI components (ObligationCard, Calendar, etc.)
│       ├── hooks/               # TanStack Query hooks & auth state
│       └── lib/                 # API client, Supabase client, deep-link helpers
├── services/
│   └── api/                     # Python FastAPI backend + background workers
│       ├── app/
│       │   ├── api/             # Versioned REST routers (/v1/...)
│       │   ├── core/            # Config, JWT verification, encryption, audit logger
│       │   ├── services/
│       │   │   ├── gmail/       # OAuth, metadata discovery, body fetch, Pub/Sub watch
│       │   │   ├── ai/          # Classifier, structured extractor, validator, confidence
│       │   │   ├── obligations/ # Dedup, change detection, status transitions, recurrence
│       │   │   └── notify/      # APNs/FCM via Expo Push, in-app, optional email (Resend)
│       │   └── workers/         # Idempotent background jobs (sync, parse, reminders)
│       └── tests/               # pytest unit, integration, tenant-isolation & corpus tests
├── supabase/
│   ├── migrations/              # Versioned PostgreSQL migrations + RLS policies
│   └── seed.sql                 # Local dev seed data (test households & categories)
├── packages/
│   └── contracts/               # Shared OpenAPI / JSON schemas (extraction & API types)
└── README.md
```

---

## 🗺️ System Architecture Overview

```text
┌───────────────────────────────────────────────────────────────────────┐
│                          MOBILE CLIENT (V1)                           │
│           React Native + Expo (iOS & Android, Deep Linking)           │
└──────────────────────────────────┬────────────────────────────────────┘
                                   │ HTTPS / TLS 1.3 (Supabase JWT)
┌──────────────────────────────────▼────────────────────────────────────┐
│                       FASTAPI BACKEND (Railway)                       │
│  ┌──────────────┐  ┌─────────────────┐  ┌──────────────────────────┐  │
│  │ Auth & RBAC  │  │ Sender Policy   │  │   Obligation Engine      │  │
│  │ Middleware   │  │ Gate (Backend)  │  │ (CRUD, Dedup, Recurrence)│  │
│  └──────┬───────┘  └────────┬────────┘  └────────────┬─────────────┘  │
└─────────┼───────────────────┼────────────────────────┼────────────────┘
          │                   │                        │
┌─────────▼───────────────────▼────────────────────────▼────────────────┐
│                      SUPABASE (PostgreSQL + RLS)                      │
│  Auth │ Vault (Encrypted OAuth Tokens) │ 17+ Core Tables │ Audit Logs │
└─────────▲───────────────────▲────────────────────────▲────────────────┘
          │                   │                        │
┌─────────┴──────────┐ ┌──────┴────────────────┐ ┌─────┴────────────────┐
│  GMAIL SYNC WORKER │ │ AI INTELLIGENCE LAYER │ │ NOTIFICATION WORKER  │
│ • Pub/Sub Webhook  │ │ • Approved Senders    │ │ • Expo Push (APNs +  │
│ • 15m Poll Fallback│ │   ONLY (Hard Gate)    │ │   FCM)               │
│ • Stage 1: Metadata│ │ • Gemini Flash JSON   │ │ • In-App Inbox       │
│ • Stage 2: Bodies  │ │ • Field Validation    │ │ • Optional Email     │
│   (Approved Only)  │ │ • Hybrid Confidence   │ │   (Resend)           │
│                    │ │ • Dedup & Change Det. │ │ • Timezone-aware     │
└────────────────────┘ └───────────────────────┘ └──────────────────────┘
```

---

## 🧰 Technology Stack

### Mobile App (`apps/mobile`) — React Native + Expo (App-Only)
| Component | Choice | Rationale |
|-----------|--------|-----------|
| Framework | **React Native + Expo (SDK 52+)** | Single TypeScript codebase for iOS & Android; managed native modules, EAS Build, OTA updates |
| Language | **TypeScript (strict)** | End-to-end type safety across API contracts and obligation models |
| Navigation & Deep Linking | **Expo Router** | File-based navigation + native deep linking (`lia://obligations/:id`) for push taps |
| Server State & Optimistic Cache | **TanStack Query (React Query)** | Single normalized obligation cache so marking a bill Paid on Dashboard instantly updates Calendar & Bills |
| Local UI State | **Zustand** | Lightweight state for active household filter, selected calendar date, and review modals |
| Secure Storage | **expo-secure-store** | Stores auth sessions in iOS Keychain / Android Keystore (never AsyncStorage) |
| Auth & Separate Gmail OAuth | **Supabase Auth + `expo-auth-session` / `expo-web-browser`** | Clean separation between app Sign-In and explicit Gmail OAuth browser handoff |
| Calendar UI | **Custom / `react-native-calendars`** | Supports Monthly, Weekly, Daily views + Scheduled Events & Deadline Markers |
| Styling & Accessibility | **NativeWind (Tailwind)** | Fast, consistent mobile-first UI with accessible touch targets & Dynamic Type support |

#### Internal Mobile Layering (`apps/mobile`)
1. **Presentation Layer (`app/` + `components/`):** Feature-sliced routes (`(auth)`, `(onboarding)`, `(tabs)/home`, `calendar`, `tasks`, `bills`, `settings`, `emails`, `household`, `notifications`) and reusable UI primitives (`ObligationCard`, `ReviewBanner`, `EmptyState`).
2. **State & Cache Layer (`hooks/` + `store/`):** TanStack Query owns all server data with optimistic updates and automatic invalidation; Zustand owns transient UI filters.
3. **Domain / Repository Layer (`lib/api/`):** Typed HTTP client, DTO mappers, timezone-aware date formatting, and client-side dynamic `overdue` helpers.
4. **Native Platform Layer (`lib/native/`):** `expo-secure-store`, `expo-notifications` (APNs/FCM registration & foreground/background handlers), and deep-link routing.

### Backend & Workers (`services/api`)
| Component | Choice | Rationale |
|-----------|--------|-----------|
| API Framework | **Python FastAPI** | Async, Pydantic schema validation, ideal for AI extraction & date/currency parsing |
| Database & Auth | **Supabase (PostgreSQL + Auth + Vault)** | Managed Postgres with Row-Level Security (RLS), JWT auth, encrypted token storage |
| Job Queue / Scheduler | **Redis + ARQ / Celery (or Railway Cron + DB job queue)** | Idempotent background email sync, AI extraction, and reminder dispatch |
| Hosting | **Railway** | Simple deployment for FastAPI + background worker + Redis |

### AI & Integrations
| Integration | Choice | Purpose |
|-------------|--------|---------|
| Primary LLM | **Gemini 2.5 Flash** *(or Gemini 2.0 Flash)* | Fast, low-cost structured JSON extraction with large context window |
| Fallback LLM | **GPT-4o-mini** | Redundancy for schema extraction if primary provider degrades |
| Email Source (V1) | **Google Gmail API v1 + Cloud Pub/Sub** | Metadata discovery, approved body retrieval, push watch + polling fallback |
| Mobile Push | **Expo Push Service (APNs + FCM)** | Unified iOS/Android push delivery, token invalidation handling, deep links |
| Optional Email Alerts | **Resend** | Transactional household invites & optional email reminders |
| Subscriptions (Post-Beta) | **RevenueCat** | Cross-platform iOS/Android subscriptions (CAD) |
| Monitoring & Analytics | **Sentry + PostHog** | Error tracking, extraction telemetry, activation & retention funnels |

---

## 🗄️ Data Model (Central Obligation Architecture — PRD §8)

LifeAdmin V1 uses a **central `obligations` table** with type-specific detail tables (`task_details`, `event_details`, `bill_details`, `renewal_details`). Deadlines are properties of their obligation — **never** duplicate `CalendarEvent` or `Task` records.

### Core Invariants (PRD §8.3–§8.4)
1. One email (`email_messages`) may generate multiple `extracted_information` records.
2. One `obligation` may be linked to multiple source emails via `obligation_sources` (e.g., initial booking + reschedule + reminder).
3. Each `obligation` has one primary `type` (`task | event | bill | renewal`) and exactly one matching detail record.
4. `overdue` is **system-calculated** (`status IN ('pending', 'in_progress') AND due_date < CURRENT_DATE` in user timezone), never stored as a separate mutable status.
5. A `bill` is itself a financial obligation — do **not** auto-generate a duplicate `task`.
6. An `event` is a scheduled commitment — do **not** auto-generate a duplicate `task`.
7. Private by default: another household member can only read an obligation if explicitly granted via `sharing_permissions` (or `visibility = 'shared'` with matching household membership).

### SQL Schema (`supabase/migrations/001_initial_schema.sql`)

```sql
-- 1. USERS
CREATE TABLE users (
  id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email           TEXT UNIQUE NOT NULL,
  full_name       TEXT,
  timezone        TEXT NOT NULL DEFAULT 'America/Toronto',
  default_currency TEXT NOT NULL DEFAULT 'CAD',
  plan            TEXT NOT NULL DEFAULT 'free',          -- 'free' | 'individual' | 'household'
  notification_prefs JSONB NOT NULL DEFAULT '{
    "push_enabled": true,
    "in_app_enabled": true,
    "email_enabled": false,
    "default_reminders": ["1d_before", "on_due_date"]
  }'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. HOUSEHOLDS & 3. HOUSEHOLD MEMBERS
CREATE TABLE households (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  timezone        TEXT NOT NULL DEFAULT 'America/Toronto',
  profile_meta    JSONB DEFAULT '{}'::jsonb,
  created_by      UUID NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE household_members (
  household_id    UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (household_id, user_id)
);

CREATE TABLE household_invitations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id    UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  invited_by      UUID NOT NULL REFERENCES users(id),
  invited_email   TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'revoked', 'expired')),
  token_hash      TEXT UNIQUE NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. EMAIL CONNECTIONS (Separate from Auth Sign-In)
CREATE TABLE email_connections (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider        TEXT NOT NULL DEFAULT 'gmail' CHECK (provider IN ('gmail')),
  email_address   TEXT NOT NULL,
  google_sub      TEXT,
  -- Encrypted via Supabase Vault / AES-256-GCM at application layer
  access_token_enc  TEXT NOT NULL,
  refresh_token_enc TEXT NOT NULL,
  token_expires_at  TIMESTAMPTZ,
  scopes          TEXT[] NOT NULL,
  gmail_history_id TEXT,                                 -- Watermark for incremental sync
  watch_expiration TIMESTAMPTZ,                          -- Gmail Pub/Sub watch expiry
  sync_status     TEXT NOT NULL DEFAULT 'connected' CHECK (sync_status IN ('connected', 'syncing', 'error', 'disconnected')),
  last_synced_at  TIMESTAMPTZ,
  last_error      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, email_address)
);

-- 5. SENDERS & 6. SENDER PERMISSIONS (Core Privacy Control)
CREATE TABLE senders (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  connection_id   UUID NOT NULL REFERENCES email_connections(id) ON DELETE CASCADE,
  email_address   TEXT NOT NULL,                         -- Normalized lowercase
  domain          TEXT NOT NULL,
  display_name    TEXT,
  message_count   INT NOT NULL DEFAULT 0,
  latest_message_at TIMESTAMPTZ,
  suggested_category TEXT,                               -- One of 12 PRD categories
  suggestion_confidence NUMERIC(3,2),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (connection_id, email_address)
);

CREATE TABLE sender_permissions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_id       UUID NOT NULL REFERENCES senders(id) ON DELETE CASCADE,
  status          TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'excluded', 'removed')),
  assigned_category TEXT,                                -- User-confirmed category override
  is_manual       BOOLEAN NOT NULL DEFAULT false,        -- Added manually by user
  updated_by      UUID NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, sender_id)
);

-- 7. EMAIL MESSAGES (Minimal Metadata Only — NO unapproved bodies stored)
CREATE TABLE email_messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  connection_id   UUID NOT NULL REFERENCES email_connections(id) ON DELETE CASCADE,
  sender_id       UUID REFERENCES senders(id) ON DELETE SET NULL,
  gmail_message_id TEXT NOT NULL,
  gmail_thread_id  TEXT NOT NULL,
  from_address    TEXT NOT NULL,
  from_name       TEXT,
  subject         TEXT,
  snippet         TEXT,                                  -- Short metadata snippet only
  received_at     TIMESTAMPTZ NOT NULL,
  gmail_permalink TEXT,                                  -- Deep link to open original email in Gmail
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (connection_id, gmail_message_id)
);

-- 8. EMAIL PROCESSING RECORDS
CREATE TABLE email_processing_records (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email_message_id UUID NOT NULL REFERENCES email_messages(id) ON DELETE CASCADE,
  sender_permission_snapshot TEXT NOT NULL,              -- Must be 'approved' to process body
  status          TEXT NOT NULL CHECK (status IN (
    'skipped_unapproved', 'queued', 'processing', 'processed', 'needs_review', 'ignored', 'failed'
  )),
  ai_summary      TEXT,
  detected_category TEXT,
  action_type     TEXT CHECK (action_type IN ('new', 'update', 'cancel', 'complete', 'duplicate', 'info_only', 'none')),
  model_used      TEXT,
  token_usage     JSONB,
  error_message   TEXT,
  retry_count     INT NOT NULL DEFAULT 0,
  processed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (email_message_id)
);

-- 9. EXTRACTED INFORMATION (One email -> multiple extractions)
CREATE TABLE extracted_information (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email_message_id UUID NOT NULL REFERENCES email_messages(id) ON DELETE CASCADE,
  processing_record_id UUID NOT NULL REFERENCES email_processing_records(id) ON DELETE CASCADE,
  extraction_type TEXT NOT NULL CHECK (extraction_type IN ('task', 'event', 'bill', 'renewal', 'info')),
  category        TEXT NOT NULL,                         -- One of 12 PRD categories
  extracted_payload JSONB NOT NULL,                      -- Structured fields (dates, amount, provider, etc.)
  validation_flags  JSONB DEFAULT '[]'::jsonb,           -- Deterministic validation warnings
  confidence_score  NUMERIC(3,2) NOT NULL,               -- Hybrid calibrated confidence (0.00-1.00)
  confidence_tier   TEXT NOT NULL CHECK (confidence_tier IN ('high', 'medium', 'low')),
  review_status     TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('auto_applied', 'needs_review', 'confirmed', 'corrected', 'dismissed')),
  linked_obligation_id UUID,                             -- FK added after obligations table
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. OBLIGATIONS (Central Household Responsibility Model)
CREATE TABLE obligations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  household_id    UUID REFERENCES households(id) ON DELETE SET NULL,
  assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  type            TEXT NOT NULL CHECK (type IN ('task', 'event', 'bill', 'renewal')),
  category        TEXT NOT NULL,                         -- Flexible 12-category system
  title           TEXT NOT NULL,
  description     TEXT,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'in_progress', 'completed', 'paid', 'handled', 'dismissed', 'cancelled'
  )),
  priority        TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  due_date        DATE,                                  -- Primary deadline date (used for calendar markers & overdue calc)
  due_at          TIMESTAMPTZ,                           -- Exact deadline timestamp if time-specific
  visibility      TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'shared')),
  reminder_config JSONB DEFAULT '["1d_before", "on_due_date"]'::jsonb,
  notes           TEXT,
  created_via     TEXT NOT NULL DEFAULT 'ai' CHECK (created_via IN ('ai', 'manual')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE extracted_information
  ADD CONSTRAINT fk_extracted_obligation
  FOREIGN KEY (linked_obligation_id) REFERENCES obligations(id) ON DELETE SET NULL;

-- Many-to-many traceability: One obligation <-> Multiple source emails
CREATE TABLE obligation_sources (
  obligation_id   UUID NOT NULL REFERENCES obligations(id) ON DELETE CASCADE,
  email_message_id UUID NOT NULL REFERENCES email_messages(id) ON DELETE CASCADE,
  relationship    TEXT NOT NULL DEFAULT 'created_by' CHECK (relationship IN ('created_by', 'updated_by', 'confirmed_by', 'cancelled_by', 'reminder')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (obligation_id, email_message_id)
);

-- 11. TASK DETAILS
CREATE TABLE task_details (
  obligation_id   UUID PRIMARY KEY REFERENCES obligations(id) ON DELETE CASCADE,
  action_description TEXT,
  related_obligation_id UUID REFERENCES obligations(id) ON DELETE SET NULL,
  completed_at    TIMESTAMPTZ,
  completed_by    UUID REFERENCES users(id)
);

-- 12. EVENT DETAILS
CREATE TABLE event_details (
  obligation_id   UUID PRIMARY KEY REFERENCES obligations(id) ON DELETE CASCADE,
  start_at        TIMESTAMPTZ NOT NULL,
  end_at          TIMESTAMPTZ,
  all_day         BOOLEAN NOT NULL DEFAULT false,
  timezone        TEXT NOT NULL DEFAULT 'America/Toronto',
  location        TEXT,
  provider_name   TEXT,
  booking_ref     TEXT,
  event_status    TEXT NOT NULL DEFAULT 'scheduled' CHECK (event_status IN ('scheduled', 'rescheduled', 'cancelled', 'completed'))
);

-- 13. BILL DETAILS
CREATE TABLE bill_details (
  obligation_id   UUID PRIMARY KEY REFERENCES obligations(id) ON DELETE CASCADE,
  provider_name   TEXT NOT NULL,
  amount          NUMERIC(10,2),
  currency        TEXT NOT NULL DEFAULT 'CAD',
  account_ref     TEXT,                                  -- Masked / last 4 digits only
  billing_period_start DATE,
  billing_period_end   DATE,
  payment_status  TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'handled', 'disputed')),
  paid_at         TIMESTAMPTZ,
  paid_by         UUID REFERENCES users(id)
);

-- 14. RENEWAL DETAILS
CREATE TABLE renewal_details (
  obligation_id   UUID PRIMARY KEY REFERENCES obligations(id) ON DELETE CASCADE,
  provider_name   TEXT NOT NULL,
  service_name    TEXT,
  amount          NUMERIC(10,2),
  currency        TEXT NOT NULL DEFAULT 'CAD',
  renewal_date    DATE NOT NULL,
  recurrence_rule TEXT,                                  -- 'monthly' | 'quarterly' | 'annual' | RRULE
  auto_renew      BOOLEAN,
  renewal_status  TEXT NOT NULL DEFAULT 'active' CHECK (renewal_status IN ('active', 'renewed', 'cancelled', 'expired'))
);

-- 15. SHARING PERMISSIONS (Explicit Household Sharing)
CREATE TABLE sharing_permissions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  obligation_id   UUID NOT NULL REFERENCES obligations(id) ON DELETE CASCADE,
  household_id    UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  shared_by       UUID NOT NULL REFERENCES users(id),
  shared_with_user_id UUID REFERENCES users(id),         -- NULL = shared with entire household
  access_level    TEXT NOT NULL DEFAULT 'edit' CHECK (access_level IN ('view', 'edit')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (obligation_id, household_id, shared_with_user_id)
);

-- 16. NOTIFICATIONS & DEVICE TOKENS
CREATE TABLE device_push_tokens (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform        TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
  expo_push_token TEXT NOT NULL,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  last_used_at    TIMESTAMPTZ DEFAULT now(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, expo_push_token)
);

CREATE TABLE notifications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  obligation_id   UUID REFERENCES obligations(id) ON DELETE CASCADE,
  type            TEXT NOT NULL CHECK (type IN (
    'upcoming_appointment', 'upcoming_bill', 'task_deadline', 'overdue_task',
    'new_important_info', 'ai_review_required', 'shared_assigned', 'booking_updated'
  )),
  channel         TEXT NOT NULL CHECK (channel IN ('push', 'in_app', 'email')),
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  deep_link       TEXT,                                  -- e.g., 'lia://obligations/{id}'
  scheduled_for   TIMESTAMPTZ NOT NULL,
  sent_at         TIMESTAMPTZ,
  read_at         TIMESTAMPTZ,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'cancelled')),
  dedup_key       TEXT UNIQUE,                           -- Prevents duplicate reminders
  error_message   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 17. AUDIT LOGS (Security, Sender Approvals & Household Changes)
CREATE TABLE audit_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  household_id    UUID REFERENCES households(id) ON DELETE SET NULL,
  action          TEXT NOT NULL,                         -- e.g., 'sender.approved', 'obligation.shared', 'gmail.disconnected'
  resource_type   TEXT NOT NULL,
  resource_id     UUID,
  metadata        JSONB DEFAULT '{}'::jsonb,             -- NEVER include tokens or raw email bodies
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- KEY INDEXES
CREATE INDEX idx_obligations_owner_due ON obligations(owner_user_id, due_date);
CREATE INDEX idx_obligations_household_vis ON obligations(household_id, visibility) WHERE visibility = 'shared';
CREATE INDEX idx_event_details_start ON event_details(start_at);
CREATE INDEX idx_email_messages_thread ON email_messages(connection_id, gmail_thread_id);
CREATE INDEX idx_notifications_pending ON notifications(scheduled_for) WHERE status = 'pending';
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_user_id, created_at DESC);
```

---

## 🔄 Core Workflows

### 1. Two-Stage Gmail Integration & Sender Approval Gate (PRD §7)

```text
[Auth Sign-In: Email or Google Sign-In]  <-- Separate from Gmail mailbox access
        │
        ▼ (User explicitly opts in to Connect Gmail)
[Gmail OAuth 2.0 Consent] -> Encrypted tokens saved in email_connections
        │
        ▼
STAGE 1 — SENDER DISCOVERY (Metadata-Only)
  1. Call Gmail API messages.list (limited initial window, e.g., last 90 days / 500 msgs)
  2. Fetch format=METADATA ONLY (headers: From, Date, Subject — NEVER body)
  3. Group by normalized sender email -> upsert `senders` (count, latest_message_at)
  4. Suggest category via domain/header heuristics (no body sent to LLM)
  5. User approves / excludes / searches / manually adds senders -> `sender_permissions` + `audit_logs`
        │
        ▼
STAGE 2 — APPROVED SENDER PROCESSING (Backend-Enforced Gate)
  Trigger: Gmail Push Notification (Pub/Sub -> history.list) OR 15-min Poll Fallback
  1. Fetch new message metadata since `gmail_history_id`
  2. HARD GATE (Backend): Query `sender_permissions` for (user_id, sender_email)
     ├─ NOT 'approved' -> Log `skipped_unapproved`, STOP (never fetch body, never call LLM)
     └─ IS 'approved'  -> Fetch message body in memory ONLY -> pass to AI Pipeline
  3. Discard raw email body immediately after extraction completes (never persisted to DB)
```

> **Transparency Rule (PRD §7.2):** UI disclosures must state clearly that sender selection is an **application-level processing restriction** enforced by LifeAdmin's backend, not a Google OAuth mailbox-level restriction.

---

### 2. AI Email Intelligence, Hybrid Confidence & Change Detection (PRD §6)

```text
Approved Email (In-Memory Text + Metadata)
        │
        ▼
Step 1: Pre-Validation & Sanitization
  • Strip HTML/signatures/tracking pixels; truncate >50KB; redact sensitive patterns in logs
        │
        ▼
Step 2: Structured LLM Extraction (Gemini Flash JSON Mode)
  • Outputs 0..N candidate extractions across 12 categories & 10 schemas
  • Also classifies `action_type`: new | update | cancel | complete | duplicate | info_only
        │
        ▼
Step 3: Deterministic Field Validation (Code, NOT LLM)
  • Parse & validate ISO dates/timezones (reject impossible dates, handle relative dates via received_at)
  • Validate numeric amounts & currency (default CAD if Canadian provider/locale)
  • Check required fields per type (e.g., event needs start_at; bill needs provider + due_date)
        │
        ▼
Step 4: Duplicate & Change Detection
  • Match against existing user obligations using:
    1) Same `gmail_thread_id`
    2) Same `booking_ref` or `account_ref`
    3) Same `provider_name` + `type` + date within ±14 days (or same billing period)
  • Outcomes:
    - `duplicate` -> Link source email in `obligation_sources`, do NOT create duplicate
    - `update`    -> Patch existing obligation (e.g., rescheduled date/time) + notify user (`booking_updated`)
    - `cancel`    -> Transition status to `cancelled` + cancel pending notifications
    - `complete`  -> Mark `completed` / `paid` + cancel pending notifications
    - `new`       -> Proceed to confidence gating
        │
        ▼
Step 5: Hybrid Confidence Gating (Calibrated in Beta)
  • Score = f(deterministic_field_completeness, date_validity, sender_history, llm_certainty)
  • High   (initial >= 0.80): Auto-create `obligation` + detail row; link `obligation_sources`
  • Medium (0.50 – 0.79):     Store in `extracted_information` (`needs_review`); notify review queue
  • Low    (< 0.50):          Do NOT auto-create; surface in review only if potentially actionable
```

---

### 3. Notification & Reminder Pipeline (PRD Page 8)

- **Scheduling:** When an obligation is created or its `due_date`/`start_at` changes, generate `notifications` rows for the user's configured offsets (`on_due_date`, `1d_before`, `2d_before`, `1w_before`, or custom) computed in the **user's timezone**.
- **Deduplication:** Deterministic `dedup_key` (e.g., `{obligation_id}:{user_id}:{offset}:{channel}:{date_iso}`) prevents duplicate reminders across retries.
- **Auto-Cancellation:** Database trigger / service hook immediately sets `status = 'cancelled'` on all `pending` notifications whenever an obligation becomes `completed`, `paid`, `handled`, `dismissed`, or `cancelled`.
- **Deep Linking:** Every push notification payload includes `deep_link` (`lia://obligations/{id}` or `lia://review/{extraction_id}`), opening the exact screen on tap.

---

## 🔐 Security, Privacy & Compliance (PRD §7.3–§7.4)

| Requirement | Implementation |
|-------------|----------------|
| **Strict Tenant Isolation** | PostgreSQL RLS on all 17 tables: users can only query rows they own, or obligations explicitly shared with their household via `sharing_permissions`. Private `email_connections`, `email_messages`, and unshared obligations are completely invisible to other household members. |
| **Token Security** | Gmail OAuth tokens encrypted at rest via Supabase Vault / AES-256-GCM; never logged; redacted in Sentry breadcrumbs. |
| **Zero Unapproved Body Storage** | Raw email bodies are processed transiently in worker memory and discarded; unapproved senders never trigger body retrieval. |
| **Auditability** | Every sender approval/exclusion, Gmail connect/disconnect, household invite/removal, and item share writes an immutable row to `audit_logs`. |
| **Canadian Privacy (PIPEDA) & Deletion** | Full data export endpoint (`GET /v1/privacy/export`) and cascading account/data deletion (`DELETE /v1/account`), plus immediate sync halt on Gmail disconnect. |
| **LLM Zero-Retention** | Use paid Gemini API / OpenAI enterprise endpoints with zero training/retention terms. |
| **Google Restricted Scope & CASA** | Gmail API read scopes are **Restricted**. Before public launch (outside the 100-user test cap), complete Google OAuth App Verification + **CASA Tier 2** security assessment. *(Start verification prep during Beta — do not assume sender filtering bypasses CASA.)* |

---

## 🌐 API Design (`/v1/...`)

### Auth & Profile
```text
POST   /v1/auth/signup | /login | /google | /logout
GET    /v1/me
PATCH  /v1/me                          # Update name, timezone, notification_prefs
DELETE /v1/account                     # Full account + data deletion
GET    /v1/privacy/export              # Export user data (JSON)
```

### Gmail & Sender Discovery
```text
POST   /v1/gmail/oauth/start           # Separate Gmail mailbox OAuth URL
POST   /v1/gmail/oauth/callback        # Exchange code, store encrypted tokens
GET    /v1/gmail/status                # Connection & sync health
POST   /v1/gmail/sync                  # Trigger manual incremental sync
DELETE /v1/gmail/disconnect            # Revoke token, stop sync, handle retention choice

POST   /v1/senders/discover            # Stage 1 metadata-only scan
GET    /v1/senders?status=&q=          # List discovered / approved / excluded senders
POST   /v1/senders                     # Manually add sender
PATCH  /v1/senders/:id/permission      # Approve / exclude / remove / set category
```

### Dashboard, Important Emails & Review Queue
```text
GET    /v1/dashboard?member_id=        # Aggregated 6-section command center (deduped)
GET    /v1/emails?category=&status=    # Important emails list (with AI summary & source link)
GET    /v1/review-queue                # Medium/low-confidence extractions needing confirmation
POST   /v1/extractions/:id/confirm     # Confirm & materialize obligation
POST   /v1/extractions/:id/correct     # Apply user edits & materialize obligation
POST   /v1/extractions/:id/dismiss     # Dismiss (won't reappear)
```

### Obligations (Calendar, Tasks, Bills, Renewals)
```text
GET    /v1/obligations?type=&status=&member_id=&from=&to=
POST   /v1/obligations                 # Manual create (task | event | bill | renewal)
GET    /v1/obligations/:id             # Detail + type details + linked source emails
PATCH  /v1/obligations/:id             # Edit fields, status transition, assign/reassign
DELETE /v1/obligations/:id
GET    /v1/calendar?from=&to=&member_id= # Scheduled events + obligation deadline markers
```

### Household & Sharing
```text
POST   /v1/households                  # Create household
GET    /v1/households/current          # Members, roles, pending invites
POST   /v1/households/invitations      # Invite member by email
POST   /v1/households/invitations/:id/accept | /reject
DELETE /v1/households/members/:user_id # Remove member & revoke shared access
POST   /v1/obligations/:id/share       # Explicit sharing permission
DELETE /v1/obligations/:id/share       # Revert to private
GET    /v1/audit-logs                  # Household & privacy audit trail
```

### Notifications
```text
GET    /v1/notifications               # In-app notification feed
PATCH  /v1/notifications/:id/read
POST   /v1/notifications/devices       # Register/refresh Expo push token (APNs/FCM)
DELETE /v1/notifications/devices/:token
```

---

## ☁️ Infrastructure & Deployment (V1 — Gmail-Only, No Plaid)

> Removing Plaid from V1 dramatically improves unit economics. AI extraction and managed hosting are the only variable costs in V1.

### 📐 Cost Assumptions (Per Active User / Month)
| Assumption | Value |
|-----------|-------|
| Approved-sender emails parsed per user/day | ~4 (sender allowlist eliminates >80% of inbox noise!) |
| Avg tokens per parsed email (input + output) | ~2,500 tokens |
| Gemini 2.5 Flash pricing (est.) | ~\$0.15 / 1M input tokens, ~\$0.60 / 1M output tokens (blended ~\$0.25/1M) |
| Optional email notifications (Resend) | ~10 emails/user/month |
| Mobile push (Expo Push → APNs/FCM) | Free |
| Target Pro / Household pricing (Post-Beta) | \$6.99 CAD/mo (~USD \$5.00–\$6.99) |

---

### 💰 Cost by User Scale (V1 Scope)

#### 👤 10 Users (~5–10 Beta Households)
| Service | Tier | Monthly Cost (USD) | Notes |
|---------|------|-------------------|-------|
| Supabase (Postgres + Auth + Vault) | **Free** | \$0 | 500MB DB, 50K MAU |
| Railway (FastAPI + Worker + Redis) | **Hobby** | \$5 | Single project |
| Gemini Flash (AI extraction) | **Pay-as-you-go** | ~\$0.75 | 10 × 4 × 30 × 2.5K = 3M tokens |
| Resend (invites + email alerts) | **Free** | \$0 | 3,000 emails/month included |
| Expo Push / Sentry / PostHog | **Free** | \$0 | All well within free limits |
| Google Cloud Pub/Sub | **Free** | \$0 | 10GB/month free tier |
| Apple + Google Dev Fees | Annualised | ~\$10 | \$99 + \$25/yr ÷ 12 |
| **Monthly Total** | | **~\$16/month** | |
| **Cost per user** | | **~\$1.60/user** | Fixed dev fees dominate |

---

#### 👥 100 Users (~50–70 Households)
| Service | Tier | Monthly Cost (USD) | Notes |
|---------|------|-------------------|-------|
| Supabase | **Pro** | \$25 | Daily backups, 8GB DB, no pause |
| Railway (API + Worker + Redis) | **Hobby → Pro** | \$15–\$20 | Dedicated worker for smooth sync |
| Gemini Flash (AI extraction) | **Pay-as-you-go** | ~\$7.50 | 30M tokens/month |
| Resend | **Free** | \$0 | ~1,000 emails/month |
| Expo / Sentry / PostHog / Pub/Sub | **Free** | \$0 | Still within free tiers |
| Apple + Google Dev Fees | Annualised | ~\$10 | |
| **Monthly Total** | | **~\$58–\$63/month** | |
| **Cost per user** | | **~\$0.60/user** | |
| **Break-even (at \$6.99/mo)** | | **~9 paying users** | |

---

#### 👨‍👩‍👧‍👦 1,000 Users (~600 Households)
| Service | Tier | Monthly Cost (USD) | Notes |
|---------|------|-------------------|-------|
| Supabase | **Pro** | \$25–\$35 | Small compute add-on if needed |
| Railway (API + Workers + Redis) | **Pro** | \$30–\$50 | Horizontal worker scaling |
| Gemini Flash (AI extraction) | **Pay-as-you-go** | ~\$75 | 300M tokens/month |
| Resend | **Pro** | \$20 | ~10,000 emails/month |
| Expo EAS | **Production** | \$29 | CI/CD builds + OTA updates |
| Sentry | **Team** | \$26 | Higher event volume |
| PostHog | **Free** | \$0 | Under 1M events/month |
| Apple + Google Dev Fees | Annualised | ~\$10 | |
| **Monthly Total** | | **~\$215–\$245/month** | *(vs. ~\$440+ if Plaid were included!)* |
| **Cost per user** | | **~\$0.23/user** | |
| **Est. MRR (15% paid @ \$6.99)** | | **~\$1,049/month** | |
| **Gross Margin** | | **~77–80%** | Healthy SaaS margin |

---

#### 🚀 10,000 Users (~6,000 Households)
| Service | Tier | Monthly Cost (USD) | Notes |
|---------|------|-------------------|-------|
| Supabase | **Pro + Compute** | \$100–\$200 | Dedicated compute + read replica |
| Railway / AWS ECS | **Scale** | \$150–\$250 | Auto-scaled API + worker pool |
| Gemini Flash (AI extraction) | **Pay-as-you-go / Cached** | ~\$600–\$750 | 3B tokens/month (prompt caching cuts ~30%) |
| Resend | **Business** | \$90 | ~100K emails/month |
| Expo EAS | **Enterprise / Production** | \$99 | |
| Sentry + PostHog | **Paid** | \$170 | |
| Apple + Google Dev Fees | Annualised | ~\$10 | |
| **Monthly Total** | | **~\$1,219–\$1,569/month** | |
| **Cost per user** | | **~\$0.12–\$0.16/user** | |
| **Est. MRR (15% paid @ \$6.99)** | | **~\$10,485/month** | |
| **Gross Margin** | | **~85–88%** | Strong margin without banking API fees |

---

### 📊 V1 Cost Scaling Summary

| Users | Monthly Infra Cost | Cost / User | Break-Even Paid Users | Est. MRR (15% @ \$6.99) | Gross Margin |
|-------|--------------------|-------------|-----------------------|-------------------------|--------------|
| **10** | ~\$16 | \$1.60 | 3 | \$10 | Pre-revenue |
| **100** | ~\$60 | \$0.60 | 9 | \$105 | ~43% |
| **1,000** | ~\$230 | \$0.23 | 33 | \$1,049 | ~78% |
| **10,000** | ~\$1,400 | \$0.14 | 200 | \$10,485 | ~87% |

> [!NOTE]
> **One-time / Annual Compliance Cost to Budget (Pre-Public Launch):** Google's **CASA Tier 2** security assessment (required for Restricted Gmail scopes beyond 100 test users) typically costs **\$500–\$2,000/year** depending on the authorized assessor (TAC Security / PWC / Leviathan, etc.). Budget for this before public App Store launch.
>
> **Post-V1 Note:** If optional banking integration (Plaid / Open Banking) is added in V2, expect an additional **~\$0.60/month per bank-connected user**, which should be gated strictly to a higher-tier paid plan.

---

## 📏 Non-Functional Requirements (PRD §9)

| Requirement | Target |
|-------------|--------|
| Idempotency | All Gmail sync & AI processing jobs must be 100% idempotent (unique `gmail_message_id`, unique `dedup_key`) |
| Reliability | Automatic exponential backoff retries on Gmail/LLM failures; preserve error history in `email_processing_records`; never silently drop approved messages |
| Email parse latency | < 15 seconds from Pub/Sub webhook to obligation/review item |
| Dashboard API p95 | < 300ms for normal beta usage |
| Timezone accuracy | All reminders, `overdue` calculations, and scheduled events evaluated in user/event timezone |
| Security | Zero cross-tenant leaks verified via automated RLS integration tests |
