-- LifeAdmin (Lia) V1 — Initial Database Schema (PRD §8 Central Obligation Model)
-- Run in Supabase SQL Editor or via `supabase db push`

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper: auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. USERS (mirrors auth.users)
CREATE TABLE IF NOT EXISTS public.users (
  id                  UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email               TEXT UNIQUE NOT NULL,
  full_name           TEXT,
  timezone            TEXT NOT NULL DEFAULT 'America/Toronto',
  default_currency    TEXT NOT NULL DEFAULT 'CAD',
  plan                TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'individual', 'household')),
  notification_prefs  JSONB NOT NULL DEFAULT '{
    "push_enabled": true,
    "in_app_enabled": true,
    "email_enabled": false,
    "default_reminders": ["1d_before", "on_due_date"]
  }'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create public.users profile when a user signs up via Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.users (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 2. HOUSEHOLDS & 3. HOUSEHOLD MEMBERS
CREATE TABLE IF NOT EXISTS public.households (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  timezone      TEXT NOT NULL DEFAULT 'America/Toronto',
  profile_meta  JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by    UUID NOT NULL REFERENCES public.users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_households_updated_at
  BEFORE UPDATE ON public.households
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.household_members (
  household_id  UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role          TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  joined_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (household_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.household_invitations (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id   UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  invited_by     UUID NOT NULL REFERENCES public.users(id),
  invited_email  TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'revoked', 'expired')),
  token_hash     TEXT UNIQUE NOT NULL,
  expires_at     TIMESTAMPTZ NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. EMAIL CONNECTIONS (Separate from App Sign-In)
CREATE TABLE IF NOT EXISTS public.email_connections (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL DEFAULT 'gmail' CHECK (provider IN ('gmail')),
  email_address      TEXT NOT NULL,
  google_sub         TEXT,
  access_token_enc   TEXT NOT NULL,
  refresh_token_enc  TEXT NOT NULL,
  token_expires_at   TIMESTAMPTZ,
  scopes             TEXT[] NOT NULL DEFAULT '{}',
  gmail_history_id   TEXT,
  watch_expiration   TIMESTAMPTZ,
  sync_status        TEXT NOT NULL DEFAULT 'connected' CHECK (sync_status IN ('connected', 'syncing', 'error', 'disconnected')),
  last_synced_at     TIMESTAMPTZ,
  last_error         TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, email_address)
);

CREATE TRIGGER trg_email_connections_updated_at
  BEFORE UPDATE ON public.email_connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. SENDERS & 6. SENDER PERMISSIONS
CREATE TABLE IF NOT EXISTS public.senders (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  connection_id          UUID NOT NULL REFERENCES public.email_connections(id) ON DELETE CASCADE,
  email_address          TEXT NOT NULL,
  domain                 TEXT NOT NULL,
  display_name           TEXT,
  message_count          INT NOT NULL DEFAULT 0,
  latest_message_at      TIMESTAMPTZ,
  suggested_category     TEXT,
  suggestion_confidence  NUMERIC(3,2),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (connection_id, email_address)
);

CREATE TRIGGER trg_senders_updated_at
  BEFORE UPDATE ON public.senders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.sender_permissions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  sender_id          UUID NOT NULL REFERENCES public.senders(id) ON DELETE CASCADE,
  status             TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'excluded', 'removed')),
  assigned_category  TEXT,
  is_manual          BOOLEAN NOT NULL DEFAULT false,
  updated_by         UUID NOT NULL REFERENCES public.users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, sender_id)
);

CREATE TRIGGER trg_sender_permissions_updated_at
  BEFORE UPDATE ON public.sender_permissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. EMAIL MESSAGES (Metadata only — never store unapproved email bodies)
CREATE TABLE IF NOT EXISTS public.email_messages (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  connection_id     UUID NOT NULL REFERENCES public.email_connections(id) ON DELETE CASCADE,
  sender_id         UUID REFERENCES public.senders(id) ON DELETE SET NULL,
  gmail_message_id  TEXT NOT NULL,
  gmail_thread_id   TEXT NOT NULL,
  from_address      TEXT NOT NULL,
  from_name         TEXT,
  subject           TEXT,
  snippet           TEXT,
  received_at       TIMESTAMPTZ NOT NULL,
  gmail_permalink   TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (connection_id, gmail_message_id)
);

-- 8. EMAIL PROCESSING RECORDS
CREATE TABLE IF NOT EXISTS public.email_processing_records (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  email_message_id            UUID NOT NULL REFERENCES public.email_messages(id) ON DELETE CASCADE,
  sender_permission_snapshot  TEXT NOT NULL,
  status                      TEXT NOT NULL CHECK (status IN (
    'skipped_unapproved', 'queued', 'processing', 'processed', 'needs_review', 'ignored', 'failed'
  )),
  ai_summary                  TEXT,
  detected_category           TEXT,
  action_type                 TEXT CHECK (action_type IN ('new', 'update', 'cancel', 'complete', 'duplicate', 'info_only', 'none')),
  model_used                  TEXT,
  token_usage                 JSONB,
  error_message               TEXT,
  retry_count                 INT NOT NULL DEFAULT 0,
  processed_at                TIMESTAMPTZ,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (email_message_id)
);

-- 9. OBLIGATIONS (Central Household Responsibility Model)
CREATE TABLE IF NOT EXISTS public.obligations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  household_id      UUID REFERENCES public.households(id) ON DELETE SET NULL,
  assigned_user_id  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  type              TEXT NOT NULL CHECK (type IN ('task', 'event', 'bill', 'renewal')),
  category          TEXT NOT NULL,
  title             TEXT NOT NULL,
  description       TEXT,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'in_progress', 'completed', 'paid', 'handled', 'dismissed', 'cancelled'
  )),
  priority          TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  due_date          DATE,
  due_at            TIMESTAMPTZ,
  visibility        TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'shared')),
  reminder_config   JSONB NOT NULL DEFAULT '["1d_before", "on_due_date"]'::jsonb,
  notes             TEXT,
  created_via       TEXT NOT NULL DEFAULT 'ai' CHECK (created_via IN ('ai', 'manual')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_obligations_updated_at
  BEFORE UPDATE ON public.obligations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 10. EXTRACTED INFORMATION
CREATE TABLE IF NOT EXISTS public.extracted_information (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  email_message_id      UUID NOT NULL REFERENCES public.email_messages(id) ON DELETE CASCADE,
  processing_record_id  UUID NOT NULL REFERENCES public.email_processing_records(id) ON DELETE CASCADE,
  extraction_type       TEXT NOT NULL CHECK (extraction_type IN ('task', 'event', 'bill', 'renewal', 'info')),
  category              TEXT NOT NULL,
  extracted_payload     JSONB NOT NULL,
  validation_flags      JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence_score      NUMERIC(3,2) NOT NULL,
  confidence_tier       TEXT NOT NULL CHECK (confidence_tier IN ('high', 'medium', 'low')),
  review_status         TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('auto_applied', 'needs_review', 'confirmed', 'corrected', 'dismissed')),
  linked_obligation_id  UUID REFERENCES public.obligations(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_extracted_information_updated_at
  BEFORE UPDATE ON public.extracted_information
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Many-to-many traceability: Obligation <-> Source Emails
CREATE TABLE IF NOT EXISTS public.obligation_sources (
  obligation_id     UUID NOT NULL REFERENCES public.obligations(id) ON DELETE CASCADE,
  email_message_id  UUID NOT NULL REFERENCES public.email_messages(id) ON DELETE CASCADE,
  relationship      TEXT NOT NULL DEFAULT 'created_by' CHECK (relationship IN ('created_by', 'updated_by', 'confirmed_by', 'cancelled_by', 'reminder')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (obligation_id, email_message_id)
);

-- 11. TASK DETAILS
CREATE TABLE IF NOT EXISTS public.task_details (
  obligation_id          UUID PRIMARY KEY REFERENCES public.obligations(id) ON DELETE CASCADE,
  action_description     TEXT,
  related_obligation_id  UUID REFERENCES public.obligations(id) ON DELETE SET NULL,
  completed_at           TIMESTAMPTZ,
  completed_by           UUID REFERENCES public.users(id)
);

-- 12. EVENT DETAILS
CREATE TABLE IF NOT EXISTS public.event_details (
  obligation_id  UUID PRIMARY KEY REFERENCES public.obligations(id) ON DELETE CASCADE,
  start_at       TIMESTAMPTZ NOT NULL,
  end_at         TIMESTAMPTZ,
  all_day        BOOLEAN NOT NULL DEFAULT false,
  timezone       TEXT NOT NULL DEFAULT 'America/Toronto',
  location       TEXT,
  provider_name  TEXT,
  booking_ref    TEXT,
  event_status   TEXT NOT NULL DEFAULT 'scheduled' CHECK (event_status IN ('scheduled', 'rescheduled', 'cancelled', 'completed'))
);

-- 13. BILL DETAILS
CREATE TABLE IF NOT EXISTS public.bill_details (
  obligation_id         UUID PRIMARY KEY REFERENCES public.obligations(id) ON DELETE CASCADE,
  provider_name         TEXT NOT NULL,
  amount                NUMERIC(10,2),
  currency              TEXT NOT NULL DEFAULT 'CAD',
  account_ref           TEXT,
  billing_period_start  DATE,
  billing_period_end    DATE,
  payment_status        TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'handled', 'disputed')),
  paid_at               TIMESTAMPTZ,
  paid_by               UUID REFERENCES public.users(id)
);

-- 14. RENEWAL DETAILS
CREATE TABLE IF NOT EXISTS public.renewal_details (
  obligation_id    UUID PRIMARY KEY REFERENCES public.obligations(id) ON DELETE CASCADE,
  provider_name    TEXT NOT NULL,
  service_name     TEXT,
  amount           NUMERIC(10,2),
  currency         TEXT NOT NULL DEFAULT 'CAD',
  renewal_date     DATE NOT NULL,
  recurrence_rule  TEXT,
  auto_renew       BOOLEAN,
  renewal_status   TEXT NOT NULL DEFAULT 'active' CHECK (renewal_status IN ('active', 'renewed', 'cancelled', 'expired'))
);

-- 15. SHARING PERMISSIONS
CREATE TABLE IF NOT EXISTS public.sharing_permissions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  obligation_id        UUID NOT NULL REFERENCES public.obligations(id) ON DELETE CASCADE,
  household_id         UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  shared_by            UUID NOT NULL REFERENCES public.users(id),
  shared_with_user_id  UUID REFERENCES public.users(id),
  access_level         TEXT NOT NULL DEFAULT 'edit' CHECK (access_level IN ('view', 'edit')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (obligation_id, household_id, shared_with_user_id)
);

-- 16. NOTIFICATIONS & DEVICE TOKENS
CREATE TABLE IF NOT EXISTS public.device_push_tokens (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  platform         TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
  expo_push_token  TEXT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT true,
  last_used_at     TIMESTAMPTZ DEFAULT now(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, expo_push_token)
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  obligation_id  UUID REFERENCES public.obligations(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN (
    'upcoming_appointment', 'upcoming_bill', 'task_deadline', 'overdue_task',
    'new_important_info', 'ai_review_required', 'shared_assigned', 'booking_updated'
  )),
  channel        TEXT NOT NULL CHECK (channel IN ('push', 'in_app', 'email')),
  title          TEXT NOT NULL,
  body           TEXT NOT NULL,
  deep_link      TEXT,
  scheduled_for  TIMESTAMPTZ NOT NULL,
  sent_at        TIMESTAMPTZ,
  read_at        TIMESTAMPTZ,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'cancelled')),
  dedup_key      TEXT UNIQUE,
  error_message  TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 17. AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  household_id   UUID REFERENCES public.households(id) ON DELETE SET NULL,
  action         TEXT NOT NULL,
  resource_type  TEXT NOT NULL,
  resource_id    UUID,
  metadata       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- KEY INDEXES
CREATE INDEX IF NOT EXISTS idx_obligations_owner_due ON public.obligations(owner_user_id, due_date);
CREATE INDEX IF NOT EXISTS idx_obligations_household_vis ON public.obligations(household_id, visibility) WHERE visibility = 'shared';
CREATE INDEX IF NOT EXISTS idx_event_details_start ON public.event_details(start_at);
CREATE INDEX IF NOT EXISTS idx_email_messages_thread ON public.email_messages(connection_id, gmail_thread_id);
CREATE INDEX IF NOT EXISTS idx_notifications_pending ON public.notifications(scheduled_for) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_user_id, created_at DESC);
