# 🗺️ LifeAdmin — Feature Roadmap (Aligned to V1 PRD)

> **Product:** LifeAdmin (`Lia` repo: `/Users/siddharthapal/Code/Lia`)  
> **Market:** Canada initially (CAD default, Canadian timezones)  
> **Platform:** Mobile app-only (iOS & Android via React Native + Expo)  
> **Core Positioning:** *Not an email reader, calendar, or task manager — an intelligent household obligation management system.*  
> **Core Promise:** *"Connect your email once. LifeAdmin takes care of keeping your household organized."*

---

## 📍 Roadmap Overview

```
V1.0 Beta (Controlled) → V1.0 Public Launch → V1.5 Post-Validation → V2.0 Expansion
  10–20 households          Canada Launch        Multi-Provider &      Automation &
  Gmail + Obligations +     Google CASA +        External Sync         Scale
  Household Sharing         Monetization
```

---

## 🧪 V1.0 — MVP / Controlled Beta (10–20 Households)
> **Goal:** Prove the email-to-obligation engine, deliver the central Obligation model, enable privacy-first household collaboration, and pass all 10 beta release criteria.

### 1. Authentication & Onboarding (Page 1)
- [ ] Email/password sign-up & login + Google Sign-In *(separate from Gmail mailbox authorization)*
- [ ] Household setup: Individual vs. Household account, household name, optional profile
- [ ] Explicit Gmail OAuth connection screen (clear permission disclosure, data processing explanation)
- [ ] **Two-stage Sender Discovery & Approval**:
  - Limited metadata-only initial inbox scan (sender name, address, frequency, latest message date)
  - Suggested categories where confidence permits
  - Approve, exclude, search, and manually add senders
  - Selected sender counter & backend enforcement
- [ ] Preferences: default reminder timings, notification channels, household timezone, optional member invites (skippable)

### 2. Gmail Integration & Privacy Controls (PRD §7)
- [ ] Gmail OAuth connection, reconnect, and disconnect
- [ ] Metadata-only discovery vs. approved-only body retrieval
- [ ] Backend-enforced sender allowlist/denylist (never send unapproved bodies to AI; never store unapproved bodies)
- [ ] Gmail push notifications (Pub/Sub) + reliable polling fallback
- [ ] Audit trail of sender approval/exclusion changes
- [ ] Transparent disclosure: sender selection is an app-level processing restriction, not an OAuth scope restriction

### 3. AI Email Intelligence Engine (PRD §6)
- [ ] Automated processing of approved sender emails
- [ ] 12 flexible administration categories:
  1. Appointments & healthcare
  2. School & children's activities
  3. Bills & utilities
  4. Insurance & renewals
  5. Subscriptions & memberships
  6. Banking & financial notifications *(email notices only — no bank logins)*
  7. Government & official correspondence
  8. Travel & bookings
  9. Home maintenance & services
  10. Shopping, deliveries & returns
  11. Work & personal commitments
  12. Other important administrative responsibilities
- [ ] Structured extraction across 10+ schemas (appointment, school, bill, subscription, insurance, travel, delivery, return, government, home service)
- [ ] **Structured confidence scoring** (deterministic field validation + LLM signals — not LLM self-report alone):
  - High confidence → auto-create obligation
  - Medium confidence → route to Needs Review queue
  - Low confidence → do not auto-create; surface for review only if potentially useful
- [ ] **Duplicate detection** (message IDs, thread IDs, extracted attributes, existing obligations)
- [ ] **Change detection**: New, Updated, Cancelled, Completed, Duplicate (e.g., rescheduled dentist appointment updates existing record)
- [ ] Full source traceability (link every obligation back to original Gmail message)

### 4. Central Obligation Engine & Core Views (Pages 2–6)
- [ ] **Home Dashboard (Page 2):** Household command center with 6 sections (Upcoming Events, Tasks & Actions, Upcoming Deadlines, Bills & Renewals, Needs Review, Recently Discovered), chronological sorting, urgent/overdue prioritization, household member filter, empty states, zero duplicate underlying records
- [ ] **Important Emails (Page 3):** Grouped by category, AI summary, extracted details, confidence info, confirm/correct/dismiss/create task or event/change category/open original email
- [ ] **Internal Calendar (Page 4):** Monthly, Weekly, and Daily views showing:
  - Scheduled Events (date/time, location, owner, visibility, status)
  - Obligation Deadline Markers (linked to underlying obligation — never duplicating `CalendarEvent` records)
- [ ] **Tasks & Obligations (Page 5):** Views (All, My tasks, Shared, Upcoming, Overdue [system-calculated], Completed); statuses (`pending`, `in_progress`, `completed`, `dismissed`, `cancelled`); create, edit, assign/reassign, notes, due date
- [ ] **Bills & Renewals (Page 6):** Views (Upcoming payments, Overdue, Paid/completed, Upcoming renewals, Recurring); amount, CAD/currency, due/renewal date, provider, account ref, recurrence, mark paid/handled *(no duplicate payment tasks auto-created; no bank access)*

### 5. Household Collaboration (Page 7)
- [ ] Create household, invite members, accept/reject invitations, remove members, manage roles (`owner`, `member`)
- [ ] Strict privacy model: private email connection, private messages, private obligations by default
- [ ] Explicit item-level sharing (`SharingPermission`) for events, tasks, bills, and renewals
- [ ] Task assignment & reassignment across household members
- [ ] Audit log for household and sharing changes

### 6. Notifications (Page 8)
- [ ] Channels: Mobile push (APNs for iOS + FCM for Android), In-app notifications, optional Email notifications
- [ ] Notification types: Upcoming appointment, upcoming bill, task deadline, overdue task, new important info, AI review required, shared responsibility assigned, appointment/booking updated
- [ ] Reminder options: On due date, 1 day before, 2 days before, 1 week before, custom
- [ ] Deep linking to relevant obligation screen; deduplication; auto-cancel on completion/cancellation

### 7. Settings & Privacy (Page 9)
- [ ] Account management (profile, password/auth, timezone, account deletion)
- [ ] Email connection status, sync status, reconnect/disconnect
- [ ] Sender management (approved, excluded, add/remove, category, new sender suggestions)
- [ ] Privacy disclosures, AI processing explanation, data retention, data export & deletion workflow

---

## 🚫 Explicit V1 Exclusions (Do Not Build in V1)
Per PRD §10, the following are **strictly out of scope** for V1:
- Outlook and other email providers
- Automatic bank account connections (Plaid / Open Banking)
- Automatic bill payments, form submissions, or appointment bookings
- External calendar synchronization (Google/Apple/Outlook Calendar)
- Web application (product is mobile app-only)
- WhatsApp / SMS monitoring
- Full email client functionality
- Voice assistant, smart display/fridge hardware
- Advanced household budgeting or complex document management

---

## 🚀 V1.0 Public Launch — Canada (Post-Beta)
> **Goal:** Graduate from 10–20 beta households to public iOS & Android launch in Canada.

- [ ] Complete Google Restricted Gmail Scope verification + CASA Tier 2 security assessment
- [ ] Calibrate numerical confidence thresholds from beta extraction telemetry
- [ ] In-app subscription paywall via RevenueCat (Individual & Household tiers in CAD)
- [ ] App Store & Google Play production release with Privacy Nutrition Labels & PIPEDA-compliant Privacy Policy
- [ ] Onboarding funnel optimization based on beta activation metrics

---

## 🌐 V1.5 — Post-Validation Expansion
> **Goal:** Expand coverage once core Gmail → Obligation workflow is validated.

- [ ] **Additional Email Providers:** Outlook / Microsoft 365 OAuth, iCloud / forwarding inbox
- [ ] **External Calendar Sync:** Two-way sync with Google Calendar and Apple Calendar (iCal)
- [ ] **Home Screen Widgets (iOS WidgetKit & Android App Widgets):** At-a-glance upcoming obligations on the phone home screen
- [ ] **Co-parent / Limited Sharing Roles:** Granular sharing templates (e.g., auto-share school category)
- [ ] **Screenshot / Paper Mail Capture:** Multimodal AI extraction for physical school letters & SMS screenshots
- [ ] **Smart Proactive Digests:** Weekly household digest, anomaly alerts (bill price increases, appointment gaps)

---

## 📈 V2.0 — Scale & Ecosystem
> **Goal:** Deepen household utility and expand beyond Canada.

- [ ] **Optional Banking Integration (Plaid / Canadian Open Banking):** Cross-reference email bills with bank transactions for automatic paid/missed verification
- [ ] **US & International Expansion:** Multi-currency, localized provider templates
- [ ] **Direct Platform Integrations:** School/daycare feeds (Google Classroom, ParentSquare), healthcare portals
- [ ] **Conversational Household Assistant:** Natural-language queries (*"What's due for Emma this week?"*)
- [ ] **Revenue Expansion:** Financial wellness affiliates, B2B/HR family benefits channel

---

## 🎯 Success Metrics (PRD §12)

| Category | Key Metrics |
|----------|-------------|
| **North Star** | **% of actionable emails correctly converted into useful obligations without manual intervention** |
| **Activation** | % connecting Gmail, % selecting senders, % completing onboarding, time to first useful obligation |
| **Intelligence Quality** | Extraction precision, incorrect date/amount rate, duplicate rate, % requiring manual correction, recall of actionable emails |
| **Engagement** | Weekly active households, tasks completed, reminders acted upon, shared responsibilities used, review queue usage |
| **Retention** | Week 1, Week 4, Month 3 retention; % of households still connected to Gmail |
| **Business** | Free-to-paid conversion, willingness to pay, cost per active household, AI processing cost, support cost |
