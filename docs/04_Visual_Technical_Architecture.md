# 📐 LifeAdmin (`Lia`) — Visual Technical Architecture Guide

> **Audience:** Product Owners, Founders, Designers & Engineers  
> **Scope:** LifeAdmin V1 (Canada Launch — Mobile App-Only: iOS & Android via React Native + Expo, Gmail-only, Privacy-First Household Obligations)  
> **Code Repository:** `/Users/siddharthapal/Code/Lia`  
> **How to read this doc:** Every diagram is paired with a plain-English explanation of **what happens** and **why it matters for the product**.

---

## 1. High-Level System Architecture

### Plain-English Summary
Think of LifeAdmin as **four cooperating layers**:
1. **The Mobile App (iOS & Android):** What families touch — Home Dashboard, Calendar, Tasks, Bills & Renewals, Review Queue, and Settings.
2. **The Backend API (FastAPI):** The traffic controller and rule enforcer. It checks who is logged in, enforces sender privacy rules, and manages obligations.
3. **The Database & Vault (Supabase PostgreSQL):** The single source of truth. It stores encrypted Gmail tokens, obligations, and strict database-level privacy rules so one household member can never peek at another's private data.
4. **Background Workers:** Silent helpers that listen for new Gmail messages, run AI extraction on approved senders only, and fire timezone-accurate reminders.

```mermaid
flowchart TB
    subgraph Client["Mobile Client (React Native + Expo)"]
        MobileApp["LifeAdmin App (iOS and Android)"]
    end

    subgraph Backend["Backend Services (Railway)"]
        API["FastAPI REST API (Auth, Rules, Obligations)"]
        SyncWorker["Gmail Sync Worker (Pub/Sub + 15m Fallback)"]
        AIWorker["AI Intelligence Worker (Extract, Validate, Dedup)"]
        NotifyWorker["Notification Worker (Timezone Scheduler)"]
    end

    subgraph Data["Data and Security Layer (Supabase)"]
        Auth["Supabase Auth (Email + Google Sign-In)"]
        DB["PostgreSQL Database (Central Obligation Model + RLS)"]
        Vault["Encrypted Vault (Gmail OAuth Tokens)"]
    end

    subgraph External["External Services"]
        Gmail["Google Gmail API and Pub/Sub"]
        LLM["Gemini Flash AI (Structured JSON Extraction)"]
        Push["Expo Push Service (APNs iOS + FCM Android)"]
        Resend["Resend (Invites and Optional Email Alerts)"]
    end

    MobileApp -->|"HTTPS + JWT"| API
    MobileApp -->|"Sign In"| Auth
    Push -->|"Push Notification + Deep Link"| MobileApp

    API --> DB
    API --> Vault
    API --> Resend

    Gmail -->|"New Email Webhook"| SyncWorker
    SyncWorker -->|"Read Metadata / Approved Bodies"| Gmail
    SyncWorker --> DB
    SyncWorker -->|"Approved Messages Only"| AIWorker

    AIWorker -->|"Transient In-Memory Text"| LLM
    AIWorker --> DB

    NotifyWorker --> DB
    NotifyWorker --> Push
    NotifyWorker --> Resend
```

### Why This Matters for the Product
- **App stays fast:** Heavy AI reading happens in background workers, never freezing the user's phone.
- **Privacy is structural:** The Sync Worker checks sender permissions *before* asking Gmail for an email's body or calling AI.
- **Low V1 cost:** No banking APIs (Plaid) or web app to maintain in V1 keeps monthly costs lean (~USD \$16 at 10 users, ~\$230 at 1,000 users).

---

## 2. Core Data Model (One Obligation, Many Views)

### Plain-English Summary
A key PRD rule is: **never create duplicate records for the same responsibility.**  
Instead of separate disconnected silos for Calendar, Tasks, and Bills, everything revolves around one central **`OBLIGATION`** record:
- A **Bill** lives in `OBLIGATION` + `BILL_DETAILS`. Its `due_date` automatically renders on the Calendar as a deadline marker and appears on the Home Dashboard and Bills tab — all pointing to the **exact same record**.
- One **Email** can produce multiple extractions (e.g., a school newsletter with both a field trip event and a permission form task).
- One **Obligation** can link to multiple **Emails** (e.g., initial dentist booking + reschedule + reminder) so users always have full traceability.

```mermaid
erDiagram
    USER ||--o{ HOUSEHOLD_MEMBER : "belongs to"
    HOUSEHOLD ||--o{ HOUSEHOLD_MEMBER : "has"
    USER ||--o{ EMAIL_CONNECTION : "connects Gmail"
    EMAIL_CONNECTION ||--o{ SENDER : "discovers"
    SENDER ||--|| SENDER_PERMISSION : "approved or excluded"
    EMAIL_CONNECTION ||--o{ EMAIL_MESSAGE : "stores metadata"
    EMAIL_MESSAGE ||--o{ EXTRACTED_INFORMATION : "produces 0..N"
    OBLIGATION ||--o{ OBLIGATION_SOURCE : "traced to"
    EMAIL_MESSAGE ||--o{ OBLIGATION_SOURCE : "referenced by"
    OBLIGATION ||--o| TASK_DETAILS : "if type = task"
    OBLIGATION ||--o| EVENT_DETAILS : "if type = event"
    OBLIGATION ||--o| BILL_DETAILS : "if type = bill"
    OBLIGATION ||--o| RENEWAL_DETAILS : "if type = renewal"
    OBLIGATION ||--o{ SHARING_PERMISSION : "explicitly shared"
    OBLIGATION ||--o{ NOTIFICATION : "triggers reminders"
```

### Why This Matters for the Product
- Marking a bill **Paid** on the Dashboard instantly updates the Calendar marker and cancels pending reminders — zero sync bugs between screens.
- Every item shows a **"View Original Email"** link because of `OBLIGATION_SOURCE`.

---

## 3. Flow 1 — Onboarding, Separate Sign-In & Sender Discovery (Stage 1)

### Plain-English Summary
Signing into LifeAdmin and connecting Gmail are **two completely separate steps**. A user can create an account first without giving email access. Once they choose to connect Gmail, Stage 1 scans **metadata only** (who sent the email and when — never the body) so the user stays in full control of which senders LifeAdmin is allowed to read.

```mermaid
sequenceDiagram
    actor User
    participant App as Mobile App
    participant API as Backend API
    participant Gmail as Google Gmail API
    participant DB as Database and Audit Log

    User->>App: Sign up (Email or Google Sign-In)
    App->>API: Create account and optional Household
    API->>DB: Save User and Household (No Gmail access yet)
    API-->>App: Account ready

    Note over User,App: Separate explicit step for Gmail access
    User->>App: Tap "Connect Gmail" after reading disclosure
    App->>Gmail: Open Google OAuth consent screen
    Gmail-->>API: Return OAuth authorization code
    API->>Gmail: Exchange code for access and refresh tokens
    API->>DB: Store encrypted tokens in Vault

    Note over API,Gmail: Stage 1 — Metadata-Only Sender Discovery
    API->>Gmail: Fetch recent message headers ONLY (From, Date, Subject)
    Gmail-->>API: Return metadata (NO email bodies)
    API->>DB: Group senders, count frequency, suggest categories
    API-->>App: Show Sender Discovery list

    User->>App: Approve school, utility, clinic senders; Exclude newsletters
    App->>API: Save sender selections
    API->>DB: Save SenderPermissions + write AuditLog
    API-->>App: Onboarding complete (Approved senders now monitored)
```

### Why This Matters for the Product
- **Builds immediate trust:** Users see *exactly* which senders will be read before a single email body is processed by AI.
- **Cuts AI costs by ~80%:** Newsletters, promos, and personal chats are never sent to the AI model.

---

## 4. Flow 2 — Approved Email Processing & AI Extraction (Stage 2)

### Plain-English Summary
When a new email lands in the user's Gmail, LifeAdmin runs a strict **Backend Privacy Gate**:
1. Is the sender on the user's **Approved** list? If **no**, stop immediately — do not fetch the body and do not call AI.
2. If **yes**, read the email body temporarily in memory, extract structured fields with AI, validate dates/amounts with deterministic code, and calculate a **Hybrid Confidence Score**.
3. **High confidence** items appear automatically; **Medium confidence** items go to **Needs Review**; raw email text is discarded immediately after processing.

```mermaid
sequenceDiagram
    participant Gmail as Gmail and Pub/Sub
    participant Sync as Gmail Sync Worker
    participant DB as PostgreSQL DB
    participant AI as AI Worker (Gemini Flash)
    participant Notify as Notification Worker

    Gmail->>Sync: Push notification (New mailbox activity)
    Sync->>Gmail: Fetch new message metadata since last watermark
    Gmail-->>Sync: Return From, Subject, Thread ID, Message ID

    Sync->>DB: Check SenderPermission for (User, Sender)
    alt Sender is NOT Approved
        Sync->>DB: Record "skipped_unapproved" (Stop here)
        Note over Sync: Email body is NEVER fetched or sent to AI
    else Sender IS Approved
        Sync->>Gmail: Fetch email body (held in memory only)
        Gmail-->>Sync: Return email body
        Sync->>AI: Send sanitized text + metadata for extraction
        AI->>AI: Classify (12 categories) + Extract JSON + Validate dates/amounts
        AI->>DB: Check existing obligations (Duplicate / Change Detection)
        AI->>AI: Compute Hybrid Confidence (High / Medium / Low)
        Note over AI: Discard raw email body from memory

        alt High Confidence (Auto-Create or Update)
            AI->>DB: Create/Update Obligation + Link Source Email
            AI->>Notify: Schedule timezone-aware reminders
        else Medium Confidence (Needs Confirmation)
            AI->>DB: Save to ExtractedInformation (status = needs_review)
            AI->>Notify: Send "AI Review Required" alert
        else Low Confidence
            AI->>DB: Save as info_only / review only if potentially useful
        end
    end
```

### Why This Matters for the Product
- **Accuracy before automation:** Uncertain dates or missing dollar amounts never pollute the user's calendar silently.
- **No body hoarding:** Because raw bodies are discarded right after parsing, security exposure is minimized.

---

## 5. Flow 3 — Duplicate & Change Detection Logic

### Plain-English Summary
Real-world emails are messy: a dentist sends a booking confirmation, then a reschedule, then a 24-hour reminder. A utility sends a bill, then a "due soon" reminder. This flow shows how LifeAdmin recognizes whether an email is **new**, an **update**, a **cancellation**, a **completion**, or a **duplicate** — keeping the user's dashboard clean.

```mermaid
flowchart TD
    Start["Approved Email Extracted"] --> Match["Search Existing Obligations (Same Thread ID, Booking Ref, or Provider + Date Window)"]
    Match --> Found{"Matching Obligation Found?"}

    Found -->|"No"| ActionNew["Classify as NEW"]
    ActionNew --> ConfCheck{"High Confidence?"}
    ConfCheck -->|"Yes"| CreateOb["Create New Obligation + Link Source Email"]
    ConfCheck -->|"No"| QueueReview["Send to Needs Review Queue"]

    Found -->|"Yes"| ChangeType{"What does the new email say?"}
    ChangeType -->|"Same details / Reminder"| Dup["DUPLICATE: Link Email to Existing Obligation (No new record)"]
    ChangeType -->|"New date, time, or amount"| Upd["UPDATE: Modify Existing Obligation + Reschedule Reminders + Notify User"]
    ChangeType -->|"Appointment or booking cancelled"| Cancel["CANCEL: Set Status = Cancelled + Cancel Pending Reminders"]
    ChangeType -->|"Payment received / Done"| Done["COMPLETE: Set Status = Paid or Completed + Cancel Pending Reminders"]
```

### Why This Matters for the Product
- Prevents the #1 annoyance of automated tools: seeing the same dentist appointment or hydro bill listed three times.
- Reschedules and cancellations keep the household calendar trustworthy without manual cleanup.

---

## 6. Flow 4 — Human-in-the-Loop Review Queue

### Plain-English Summary
When AI isn't fully certain (for example, an email mentions "next Tuesday" ambiguously or omits a bill amount), the item lands in the **Needs Review** section on the Home Dashboard. The user can confirm, fix, or dismiss it in one tap — and dismissed items will never keep popping back up.

```mermaid
sequenceDiagram
    actor User
    participant App as Mobile App (Needs Review)
    participant API as Backend API
    participant DB as PostgreSQL DB
    participant Notify as Notification Worker

    User->>App: Open Needs Review item
    App-->>User: Show AI summary, extracted fields, and "Open Original Email" link

    alt User taps Confirm
        User->>App: Confirm extracted details
        App->>API: POST /v1/extractions/{id}/confirm
        API->>DB: Create Obligation + mark extraction "confirmed"
        API->>Notify: Schedule reminders
        API-->>App: Item moved to Calendar / Tasks / Bills
    else User taps Edit and Save
        User->>App: Correct date, amount, or category
        App->>API: POST /v1/extractions/{id}/correct
        API->>DB: Create Obligation with user values + mark "corrected"
        API->>Notify: Schedule reminders
        API-->>App: Corrected obligation saved
    else User taps Dismiss
        User->>App: Dismiss irrelevant item
        App->>API: POST /v1/extractions/{id}/dismiss
        API->>DB: Mark extraction "dismissed" (never resurfaced)
        API-->>App: Removed from queue
    end
```

### Why This Matters for the Product
- **User stays in control:** Users build trust when they see the app ask politely instead of guessing wrong.
- **Improves the product over time:** Tracking how often users tap *Confirm* vs. *Correct* vs. *Dismiss* directly measures AI quality (PRD §12).

---

## 7. Flow 5 — Obligation Lifecycle (How Statuses & Overdue Work)

### Plain-English Summary
Every obligation moves through a clean lifecycle. Importantly, **`Overdue` is NOT a separate status stored in the database** — it is calculated automatically whenever an active obligation's due date passes in the user's local timezone. Once an obligation reaches a terminal state (`Completed`, `Paid`, `Handled`, `Cancelled`, or `Dismissed`), all future reminders stop automatically.

```mermaid
stateDiagram-v2
    [*] --> Pending : Created by AI or User
    Pending --> InProgress : User starts working on task
    Pending --> Completed : Marked Done / Paid / Handled
    InProgress --> Completed : Marked Done / Paid / Handled
    Pending --> Cancelled : Booking cancelled (Email or User)
    InProgress --> Cancelled : Cancelled by User
    Pending --> Dismissed : User dismisses obligation

    Completed --> [*] : History retained, reminders stopped
    Cancelled --> [*] : Reflected on calendar, reminders stopped
    Dismissed --> [*] : Hidden from active views, reminders stopped

    note right of Pending
        Overdue is calculated dynamically:
        Status is Pending or InProgress
        AND due_date has passed in user timezone
    end note
```

### Why This Matters for the Product
- **Consistent overdue badges everywhere:** The Dashboard, Tasks tab, Bills tab, and Calendar always agree on what is overdue.
- **No nagging after completion:** Marking something done immediately silences scheduled reminders.

---

## 8. Flow 6 — Household Collaboration & Privacy Isolation

### Plain-English Summary
Two partners (or family members) can belong to the same Household while keeping their email accounts and personal obligations **100% private by default**. Sharing is always **explicit** — and enforced inside the database itself (Row-Level Security), not just hidden in the mobile UI.

```mermaid
sequenceDiagram
    actor Alice as Partner A (Owner)
    actor Bob as Partner B (Member)
    participant App as Mobile App
    participant API as Backend API
    participant DB as PostgreSQL (with RLS)

    Note over Alice,DB: Both users sign in separately with private Gmail connections
    Alice->>App: View private doctor appointment and child school event
    Alice->>App: Tap "Share with Household" on child school event
    App->>API: POST /v1/obligations/{school_id}/share
    API->>DB: Insert SharingPermission + AuditLog
    API-->>App: School event is now Shared

    Bob->>App: Open Home Dashboard and Calendar
    App->>API: GET /v1/dashboard (with Bob's JWT)
    API->>DB: Query Obligations under Bob's RLS security context
    DB-->>API: Return Bob's private items + Alice's SHARED school event
    Note over DB: Alice's private doctor appointment and Gmail messages are blocked by DB RLS
    API-->>App: Render Bob's Dashboard (Zero private data leaked)

    Alice->>App: Assign school permission form task to Bob
    App->>API: PATCH /v1/obligations/{task_id} (assigned_user_id = Bob)
    API->>DB: Update assignee + AuditLog + Queue "Shared Assigned" push alert
    API-->>Bob: Push notification: "Alice assigned you: Sign field trip form"
```

### Why This Matters for the Product
- **Safe household adoption:** Couples and families can coordinate school trips and hydro bills without worrying that private work emails or personal medical visits will ever leak.
- **Instant revocation:** If a member is removed from the household, database RLS immediately revokes their access to shared items.

---

## 9. Flow 7 — Timezone-Aware Notifications & Deep Linking

### Plain-English Summary
Reminders are calculated in the **user's configured timezone** (e.g., `America/Toronto`, `America/Vancouver`) and delivered across Push (iOS APNs / Android FCM), In-App, and optional Email. Tapping a notification opens the exact Event, Task, Bill, or Review item directly inside LifeAdmin.

```mermaid
sequenceDiagram
    participant Cron as Notification Worker (Hourly / Minute Tick)
    participant DB as PostgreSQL DB
    participant Push as Expo Push (APNs / FCM)
    participant Email as Resend (Optional Email)
    actor User as User Phone

    Cron->>DB: Query pending notifications where scheduled_for <= now()
    DB-->>Cron: Return due notifications (already deduped via dedup_key)

    loop For each due notification
        Cron->>DB: Verify linked Obligation is still active (not completed/cancelled)
        alt Obligation already completed or cancelled
            Cron->>DB: Mark notification "cancelled" (Do not send)
        else Still active
            Cron->>Push: Send push with deep_link ("lia://obligations/{id}")
            Push-->>User: Deliver OS Push Notification
            opt User enabled Email alerts
                Cron->>Email: Send reminder email
            end
            Cron->>DB: Mark notification "sent" (or log failure for retry)
        end
    end

    User->>User: Tap Push Notification
    User->>DB: App opens directly to Obligation Detail screen via Deep Link
```

### Why This Matters for the Product
- **Zero duplicate pings:** Every reminder has a unique `dedup_key`, so server retries never spam the user's phone.
- **Actionable in one tap:** Deep linking takes the user straight to the bill or form deadline instead of dumping them on a generic home screen.

---

## 10. Flow 8 — Privacy Controls: Gmail Disconnect & Account Deletion

### Plain-English Summary
Users always hold the kill switch. Disconnecting Gmail stops synchronization immediately, and deleting an account cleanly removes all personal data and tokens.

```mermaid
flowchart LR
    subgraph Disconnect["Disconnect Gmail Flow"]
        D1["User taps Disconnect Gmail"] --> D2["Revoke OAuth Token with Google"]
        D2 --> D3["Delete Encrypted Tokens from Vault"]
        D3 --> D4["Stop Pub/Sub Watch and Sync Jobs"]
        D4 --> D5["Apply User Retention Choice + Write AuditLog"]
    end

    subgraph Delete["Delete Account Flow"]
        A1["User confirms Delete Account"] --> A2["Revoke Gmail Tokens and Push Tokens"]
        A2 --> A3["Remove from Household (Revoke Shared Links)"]
        A3 --> A4["Cascade Delete User, Connections, Metadata, Private Obligations"]
        A4 --> A5["Confirm Deletion Complete"]
    end
```

### Why This Matters for the Product
- Required for **Apple App Store**, **Google Play**, **Google Restricted Scope (CASA) Verification**, and **Canadian privacy law (PIPEDA)**.
- Gives privacy-conscious parents confidence to try LifeAdmin knowing they can walk away cleanly at any time.

---

## 11. Infrastructure & Deployment Architecture

### Plain-English Summary
This diagram shows **where every piece of LifeAdmin actually runs in the cloud** and **how code gets from the `/Users/siddharthapal/Code/Lia` repository onto users' phones**. We intentionally use managed cloud services (Railway, Supabase, Expo EAS) so a solo founder spends time building product features instead of babysitting servers.

```mermaid
flowchart TB
    subgraph DevOps["Code and Release Pipeline"]
        Repo["GitHub Monorepo (/Users/siddharthapal/Code/Lia)"]
        EAS["Expo EAS Build (iOS and Android Builds)"]
        Stores["Apple App Store (TestFlight) and Google Play"]
    end

    subgraph Users["End Users (Canada Initial Launch)"]
        iOS["iOS Devices"]
        Android["Android Devices"]
    end

    subgraph Railway["Railway Cloud (Application Runtime)"]
        API["FastAPI Web Service (HTTPS / TLS 1.3)"]
        Redis["Redis Job Queue"]
        Workers["Background Workers (Gmail Sync, AI Parser, Reminders)"]
    end

    subgraph Supabase["Supabase Cloud (Managed Data Platform)"]
        SupaAuth["Supabase Auth (JWT Identity)"]
        PG["PostgreSQL DB (17 Tables + RLS + Daily Backups)"]
        Vault["Encrypted Vault (Gmail OAuth Tokens)"]
    end

    subgraph Managed["Third-Party Cloud Services"]
        GCP["Google Cloud (Gmail API + Pub/Sub Webhooks)"]
        Gemini["Google AI (Gemini Flash) + OpenAI Fallback"]
        Push["Expo Push -> APNs (Apple) and FCM (Google)"]
        Resend["Resend (Invites and Optional Email Alerts)"]
    end

    subgraph Ops["Monitoring and Product Analytics"]
        Sentry["Sentry (Errors and Crash Alerts)"]
        PostHog["PostHog (Activation and Quality Funnels)"]
    end

    Repo -->|"Mobile Releases"| EAS
    EAS --> Stores
    Stores --> iOS
    Stores --> Android
    Repo -->|"Auto-Deploy API and Workers"| Railway

    iOS -->|"HTTPS API"| API
    Android -->|"HTTPS API"| API
    iOS --> SupaAuth
    Android --> SupaAuth

    API --> Redis
    Redis --> Workers
    API --> PG
    API --> Vault
    Workers --> PG
    Workers --> Vault

    GCP -->|"Push Webhook"| API
    Workers -->|"Metadata / Approved Bodies"| GCP
    Workers -->|"In-Memory Extraction"| Gemini
    Workers --> Push
    Workers --> Resend
    Push --> iOS
    Push --> Android

    API -.-> Sentry
    Workers -.-> Sentry
    iOS -.-> Sentry
    Android -.-> Sentry
    iOS -.-> PostHog
    Android -.-> PostHog
    API -.-> PostHog
```

### Environments & Scaling Snapshot
- **Two Isolated Environments:** `Development` (local/staging Supabase + Google OAuth Test mode) and `Production` (separate Supabase Pro project with automated daily backups + Railway production project).
- **Zero-Server Overhead:** No Kubernetes or manual server patching — Railway auto-scales API/worker containers and Supabase manages PostgreSQL backups and TLS.
- **V1 Monthly Cost Snapshot (Gmail-only, no Plaid):**
  - **10 users (Beta):** ~\$16/month
  - **100 users:** ~\$60/month
  - **1,000 users:** ~\$230/month (~78% gross margin at \$6.99/mo with 15% paid conversion)
  - **10,000 users:** ~\$1,400/month (~87% gross margin)

### Why This Matters for the Product
- **Fast iteration:** Pushing to GitHub deploys backend fixes in minutes and ships mobile updates via Expo EAS without complex DevOps.
- **Built-in resilience:** Redis queues ensure that if Gmail or Gemini briefly hiccups, email parsing jobs retry safely instead of losing a parent's school notice or hydro bill.
- **Full visibility:** PostHog tracks PRD §12 product metrics (extraction accuracy, review queue rate, retention) while Sentry alerts on crashes before users report them.

---

## 12. Quick Glossary for Product Owners

| Term | Plain-English Meaning |
|---|---|
| **OAuth 2.0** | Secure "Sign in / Connect with Google" handshake — LifeAdmin never sees or stores the user's Gmail password. |
| **Metadata vs. Body** | Metadata is the envelope (From, Subject, Date). Body is the letter inside. Stage 1 only reads envelopes; Stage 2 only opens letters from approved senders. |
| **RLS (Row-Level Security)** | A lock built directly into the PostgreSQL database so every query automatically filters out data the logged-in user isn't allowed to see. |
| **Hybrid Confidence** | Combining code-based checks (is this a real calendar date? is the dollar amount valid?) with AI certainty so the app doesn't blindly trust an LLM. |
| **Idempotent Job** | A background task that produces the exact same result even if it accidentally runs twice — preventing duplicate bills or duplicate reminders. |
| **Deep Link** | A special in-app URL (`lia://obligations/123`) that opens a specific screen when a user taps a push notification. |
| **CASA Tier 2** | Google's independent security assessment required before launching a Gmail-connected app publicly beyond 100 test users. |
