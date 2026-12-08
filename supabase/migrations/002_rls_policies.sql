-- LifeAdmin (Lia) V1 — Row-Level Security (RLS) Policies
-- Principle: Private by default. Household members can ONLY see explicitly shared obligations.

-- Helper function: is current user a member of a household?
CREATE OR REPLACE FUNCTION public.is_household_member(hid UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.household_members hm
    WHERE hm.household_id = hid AND hm.user_id = auth.uid()
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Helper function: can current user view an obligation?
CREATE OR REPLACE FUNCTION public.can_access_obligation(oid UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.obligations o
    WHERE o.id = oid
      AND (
        o.owner_user_id = auth.uid()
        OR (
          o.visibility = 'shared'
          AND o.household_id IS NOT NULL
          AND public.is_household_member(o.household_id)
          AND EXISTS (
            SELECT 1 FROM public.sharing_permissions sp
            WHERE sp.obligation_id = o.id
              AND sp.household_id = o.household_id
              AND (sp.shared_with_user_id IS NULL OR sp.shared_with_user_id = auth.uid())
          )
        )
      )
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Enable RLS on ALL tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.households ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.senders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sender_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_processing_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extracted_information ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.obligations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.obligation_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.renewal_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sharing_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- USERS: users see & edit their own profile; household members can view basic member identity
CREATE POLICY users_self_all ON public.users
  FOR ALL USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- HOUSEHOLDS & MEMBERS
CREATE POLICY households_member_select ON public.households
  FOR SELECT USING (public.is_household_member(id) OR created_by = auth.uid());

CREATE POLICY households_owner_insert ON public.households
  FOR INSERT WITH CHECK (created_by = auth.uid());

CREATE POLICY households_owner_update ON public.households
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM public.household_members hm
      WHERE hm.household_id = id AND hm.user_id = auth.uid() AND hm.role = 'owner'
    )
  );

CREATE POLICY household_members_select ON public.household_members
  FOR SELECT USING (public.is_household_member(household_id));

CREATE POLICY household_invitations_select ON public.household_invitations
  FOR SELECT USING (
    public.is_household_member(household_id)
    OR invited_email = (SELECT email FROM public.users WHERE id = auth.uid())
  );

-- STRICTLY PRIVATE TABLES (Owner ONLY — never visible to other household members)
CREATE POLICY email_connections_owner ON public.email_connections
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY senders_owner ON public.senders
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY sender_permissions_owner ON public.sender_permissions
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY email_messages_owner ON public.email_messages
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY email_processing_records_owner ON public.email_processing_records
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY extracted_information_owner ON public.extracted_information
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY device_push_tokens_owner ON public.device_push_tokens
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY notifications_owner ON public.notifications
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- OBLIGATIONS & DETAIL TABLES (Owner + Explicitly Shared Household Members)
CREATE POLICY obligations_select ON public.obligations
  FOR SELECT USING (public.can_access_obligation(id));

CREATE POLICY obligations_insert ON public.obligations
  FOR INSERT WITH CHECK (owner_user_id = auth.uid());

CREATE POLICY obligations_update ON public.obligations
  FOR UPDATE USING (
    owner_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.sharing_permissions sp
      WHERE sp.obligation_id = id
        AND sp.access_level = 'edit'
        AND public.is_household_member(sp.household_id)
        AND (sp.shared_with_user_id IS NULL OR sp.shared_with_user_id = auth.uid())
    )
  );

CREATE POLICY obligations_delete ON public.obligations
  FOR DELETE USING (owner_user_id = auth.uid());

CREATE POLICY task_details_access ON public.task_details
  FOR ALL USING (public.can_access_obligation(obligation_id));

CREATE POLICY event_details_access ON public.event_details
  FOR ALL USING (public.can_access_obligation(obligation_id));

CREATE POLICY bill_details_access ON public.bill_details
  FOR ALL USING (public.can_access_obligation(obligation_id));

CREATE POLICY renewal_details_access ON public.renewal_details
  FOR ALL USING (public.can_access_obligation(obligation_id));

-- OBLIGATION SOURCES: owner only (keeps private email metadata private)
CREATE POLICY obligation_sources_owner ON public.obligation_sources
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.email_messages em
      WHERE em.id = email_message_id AND em.user_id = auth.uid()
    )
  );

-- SHARING PERMISSIONS
CREATE POLICY sharing_permissions_select ON public.sharing_permissions
  FOR SELECT USING (shared_by = auth.uid() OR public.is_household_member(household_id));

CREATE POLICY sharing_permissions_manage ON public.sharing_permissions
  FOR ALL USING (shared_by = auth.uid()) WITH CHECK (shared_by = auth.uid());

-- AUDIT LOGS
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT USING (
    actor_user_id = auth.uid()
    OR (household_id IS NOT NULL AND public.is_household_member(household_id))
  );
