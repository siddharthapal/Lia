import { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { Session } from '@supabase/supabase-js';

import {
  GlassBackground,
  GlassCard,
  GlassPill,
  GlassSegment,
  PrimaryButton,
} from '@/components/ui/Glass';
import { Palette, Radii, Spacing } from '@/constants/theme';
import { apiRequest } from '@/lib/api';
import { supabase } from '@/lib/supabase';

interface HouseholdResponse {
  household: { id: string; name: string; timezone: string } | null;
  role: string | null;
  members?: { user_id: string; role: string; users?: { email?: string; full_name?: string } }[];
  invitations?: { id: string; invited_email: string; role: string; status: string }[];
}

interface IncomingInvite {
  id: string;
  household_id: string;
  role: string;
  households?: { name?: string };
}

interface NotificationPrefs {
  push_enabled: boolean;
  in_app_enabled: boolean;
  email_enabled: boolean;
  default_reminders: string[];
}

const REMINDER_OPTIONS = [
  { key: 'on_due_date', label: 'Due day' },
  { key: '1d_before', label: '1d before' },
  { key: '2d_before', label: '2d before' },
  { key: '1w_before', label: '1w before' },
] as const;

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const [session, setSession] = useState<Session | null>(null);
  const [authMode, setAuthMode] = useState<'Sign In' | 'Create Account'>('Sign In');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);
  const [householdName, setHouseholdName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [currentHousehold, setCurrentHousehold] = useState<HouseholdResponse | null>(null);
  const [incomingInvites, setIncomingInvites] = useState<IncomingInvite[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>({
    push_enabled: true,
    in_app_enabled: true,
    email_enabled: false,
    default_reminders: ['1d_before', 'on_due_date'],
  });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState('');
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => subscription.unsubscribe();
  }, []);

  async function refreshHousehold() {
    try {
      const [hh, inv, me] = await Promise.all([
        apiRequest<HouseholdResponse>('/households/current'),
        apiRequest<{ invitations: IncomingInvite[] }>('/households/invitations/mine'),
        apiRequest<{ notification_prefs?: NotificationPrefs }>('/me'),
      ]);
      setCurrentHousehold(hh);
      setIncomingInvites(inv.invitations ?? []);
      if (me?.notification_prefs) {
        setNotifPrefs((prev) => ({ ...prev, ...me.notification_prefs }));
      }
    } catch {
      // Backend may be offline
    }
  }

  async function saveNotifPrefs(next: NotificationPrefs) {
    setNotifPrefs(next);
    try {
      await apiRequest('/me', {
        method: 'PATCH',
        body: JSON.stringify({ notification_prefs: next }),
      });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not save preferences');
    }
  }

  function toggleReminderOffset(key: string) {
    const exists = notifPrefs.default_reminders.includes(key);
    const nextList = exists
      ? notifPrefs.default_reminders.filter((k) => k !== key)
      : [...notifPrefs.default_reminders, key];
    saveNotifPrefs({ ...notifPrefs, default_reminders: nextList });
  }

  async function handleExportData() {
    setExporting(true);
    try {
      const data = await apiRequest<Record<string, unknown>>('/privacy/export');
      const json = JSON.stringify(data, null, 2);
      await Share.share({
        title: 'LifeAdmin PIPEDA Data Export',
        message: json,
      });
    } catch (err) {
      Alert.alert('Export Error', err instanceof Error ? err.message : 'Could not export data');
    } finally {
      setExporting(false);
    }
  }

  async function handleDeleteAccount() {
    if (!deleteConfirmEmail.trim()) {
      Alert.alert('Confirmation Required', 'Please enter your account email to confirm deletion.');
      return;
    }
    setDeleting(true);
    try {
      await apiRequest('/account', {
        method: 'DELETE',
        body: JSON.stringify({ confirm_email: deleteConfirmEmail.trim() }),
      });
      await supabase.auth.signOut();
      setSession(null);
      setShowDeleteConfirm(false);
      setDeleteConfirmEmail('');
      Alert.alert('Account Deleted', 'Your account, Gmail tokens, and data have been permanently deleted.');
    } catch (err) {
      Alert.alert('Deletion Error', err instanceof Error ? err.message : 'Could not delete account');
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    if (!session) {
      setCurrentHousehold(null);
      setIncomingInvites([]);
      return;
    }
    refreshHousehold();
  }, [session]);

  async function handleInviteMember() {
    if (!inviteEmail.trim()) return;
    setLoading(true);
    try {
      await apiRequest('/households/invitations', {
        method: 'POST',
        body: JSON.stringify({ invited_email: inviteEmail.trim(), role: 'member' }),
      });
      setInviteEmail('');
      await refreshHousehold();
      Alert.alert('Invitation Sent', 'Your household member can accept it once they sign in.');
    } catch (err) {
      Alert.alert('Invite Error', err instanceof Error ? err.message : 'Could not send invite');
    } finally {
      setLoading(false);
    }
  }

  async function handleRespondInvite(id: string, action: 'accept' | 'reject') {
    setLoading(true);
    try {
      await apiRequest(`/households/invitations/${id}/${action}`, { method: 'POST' });
      await refreshHousehold();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not respond');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmitAuth() {
    if (!email.trim() || !password) {
      Alert.alert('Missing fields', 'Please enter your email and password.');
      return;
    }

    setLoading(true);
    if (authMode === 'Create Account') {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { full_name: fullName.trim() } },
      });
      setLoading(false);
      if (error) {
        Alert.alert('Sign Up Error', error.message);
        return;
      }
      setPassword('');
      if (!data.session) {
        setPendingConfirmationEmail(email.trim());
      } else {
        setSession(data.session);
        Alert.alert('Welcome to LifeAdmin', 'Your account is created and signed in.');
      }
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setLoading(false);
    if (error) {
      Alert.alert('Sign In Error', error.message);
      return;
    }
    setPassword('');
    setPendingConfirmationEmail(null);
    setSession(data.session);
  }

  async function handleCreateHousehold() {
    if (!householdName.trim()) {
      Alert.alert('Household name required', 'e.g., Pal Family');
      return;
    }
    setLoading(true);
    try {
      const hh = await apiRequest<{ id: string; name: string; timezone: string }>('/households', {
        method: 'POST',
        body: JSON.stringify({ name: householdName.trim(), timezone: 'America/Toronto' }),
      });
      setCurrentHousehold({ household: hh, role: 'owner' });
      setHouseholdName('');
      Alert.alert('Household Created', `"${hh.name}" is ready.`);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not create household');
    } finally {
      setLoading(false);
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    setSession(null);
    setEmail('');
    setPassword('');
    setFullName('');
    setPendingConfirmationEmail(null);
  }

  const userEmail = session?.user?.email ?? '';
  const initials = (userEmail[0] ?? 'L').toUpperCase();

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16, paddingBottom: 112 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.eyebrow}>Account & Privacy</Text>
            <Text style={styles.heading}>Settings</Text>
          </View>
          <GlassPill
            label={session ? 'Signed In' : pendingConfirmationEmail ? 'Verify Email' : 'Guest'}
            dotColor={
              session ? Palette.sage : pendingConfirmationEmail ? Palette.ochre : Palette.inkFaint
            }
          />
        </View>

        {session ? (
          <>
            <GlassCard>
              <View style={styles.profileRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials}</Text>
                </View>
                <View style={styles.profileInfo}>
                  <Text style={styles.profileEmail} numberOfLines={1}>
                    {userEmail}
                  </Text>
                  <Text style={styles.profileMeta}>Canada · America/Toronto · Free Plan</Text>
                </View>
              </View>

              <PrimaryButton
                label="Sign Out"
                variant="secondary"
                onPress={handleSignOut}
                style={{ marginTop: 14 }}
              />
            </GlassCard>

            <GlassCard>
              <View style={styles.sectionHeader}>
                <View style={[styles.iconBadge, { backgroundColor: Palette.indigoSoft }]}>
                  <SymbolView
                    name={{ ios: 'envelope.fill', android: 'mail', web: 'mail' }}
                    tintColor={Palette.indigo}
                    size={13}
                  />
                </View>
                <Text style={styles.cardTitle}>Gmail & Senders</Text>
              </View>
              <Text style={styles.cardSub}>
                Connect Gmail accounts separately from sign-in and approve only the senders you want
                LifeAdmin to read.
              </Text>
              <PrimaryButton
                label="Manage Gmail & Senders"
                onPress={() => router.push('/gmail-senders')}
              />
            </GlassCard>

            <GlassCard>
              <View style={styles.sectionHeader}>
                <View style={[styles.iconBadge, { backgroundColor: Palette.plumSoft }]}>
                  <SymbolView
                    name={{ ios: 'person.2.fill', android: 'group', web: 'group' }}
                    tintColor={Palette.plum}
                    size={13}
                  />
                </View>
                <Text style={styles.cardTitle}>Household</Text>
              </View>

              {incomingInvites.map((inv) => (
                <View key={inv.id} style={styles.inviteBox}>
                  <Text style={styles.cardSub}>
                    Invited to join{' '}
                    <Text style={styles.boldText}>{inv.households?.name || 'a household'}</Text>
                  </Text>
                  <View style={styles.pillRow}>
                    <GlassPill
                      label="Accept"
                      active
                      onPress={() => handleRespondInvite(inv.id, 'accept')}
                    />
                    <GlassPill
                      label="Decline"
                      onPress={() => handleRespondInvite(inv.id, 'reject')}
                    />
                  </View>
                </View>
              ))}

              {currentHousehold?.household ? (
                <View style={styles.hhContent}>
                  <Text style={styles.hhName}>{currentHousehold.household.name}</Text>
                  <Text style={styles.cardSub}>
                    {currentHousehold.role} · {currentHousehold.household.timezone} ·{' '}
                    {(currentHousehold.members ?? []).length} member
                    {(currentHousehold.members ?? []).length === 1 ? '' : 's'}
                  </Text>

                  {(currentHousehold.members ?? []).map((m) => (
                    <View key={m.user_id} style={styles.memberRow}>
                      <View style={styles.memberAvatar}>
                        <Text style={styles.memberAvatarText}>
                          {(m.users?.email?.[0] ?? 'M').toUpperCase()}
                        </Text>
                      </View>
                      <Text style={styles.memberEmail} numberOfLines={1}>
                        {m.users?.email || m.user_id}
                      </Text>
                      <Text style={styles.memberRole}>{m.role}</Text>
                    </View>
                  ))}

                  {currentHousehold.role === 'owner' ? (
                    <View style={styles.inviteForm}>
                      <TextInput
                        style={styles.input}
                        placeholder="Invite partner by email"
                        placeholderTextColor={Palette.inkFaint}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        value={inviteEmail}
                        onChangeText={setInviteEmail}
                      />
                      <PrimaryButton
                        label="Send Household Invite"
                        variant="secondary"
                        onPress={handleInviteMember}
                        loading={loading}
                      />
                      {(currentHousehold.invitations ?? []).map((inv) => (
                        <Text key={inv.id} style={styles.pendingInvite}>
                          Pending invite · {inv.invited_email}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  <Text style={styles.cardSub}>
                    Create a household to share selected bills, renewals, and school events.
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Household name (e.g., Pal Family)"
                    placeholderTextColor={Palette.inkFaint}
                    value={householdName}
                    onChangeText={setHouseholdName}
                  />
                  <PrimaryButton
                    label="Create Household"
                    onPress={handleCreateHousehold}
                    loading={loading}
                  />
                </View>
              )}
            </GlassCard>
          </>
        ) : pendingConfirmationEmail ? (
          <GlassCard>
            <View style={styles.sectionHeader}>
              <View style={[styles.iconBadge, { backgroundColor: Palette.ochreSoft }]}>
                <SymbolView
                  name={{ ios: 'envelope.badge.fill', android: 'mail', web: 'mail' }}
                  tintColor={Palette.ochre}
                  size={13}
                />
              </View>
              <Text style={styles.cardTitle}>Check Your Inbox</Text>
            </View>
            <Text style={styles.cardSub}>
              We sent a confirmation link to{' '}
              <Text style={styles.boldText}>{pendingConfirmationEmail}</Text>. Tap the link in your
              email, then sign in below.
            </Text>
            <PrimaryButton
              label="Back to Sign In"
              variant="secondary"
              onPress={() => {
                setPendingConfirmationEmail(null);
                setAuthMode('Sign In');
              }}
            />
          </GlassCard>
        ) : (
          <GlassCard>
            <View style={{ marginBottom: 14 }}>
              <GlassSegment
                options={['Sign In', 'Create Account'] as const}
                value={authMode}
                onChange={setAuthMode}
              />
            </View>

            <Text style={styles.cardTitle}>
              {authMode === 'Sign In' ? 'Welcome back' : 'Create your account'}
            </Text>
            <Text style={styles.cardSub}>
              App sign-in is kept completely separate from Gmail mailbox access.
            </Text>

            <View style={{ gap: 10 }}>
              {authMode === 'Create Account' ? (
                <TextInput
                  style={styles.input}
                  placeholder="Full name (optional)"
                  placeholderTextColor={Palette.inkFaint}
                  value={fullName}
                  onChangeText={setFullName}
                />
              ) : null}

              <TextInput
                style={styles.input}
                placeholder="Email address"
                placeholderTextColor={Palette.inkFaint}
                autoCapitalize="none"
                keyboardType="email-address"
                value={email}
                onChangeText={setEmail}
              />
              <TextInput
                style={styles.input}
                placeholder="Password (min 6 characters)"
                placeholderTextColor={Palette.inkFaint}
                secureTextEntry
                value={password}
                onChangeText={setPassword}
              />

              <PrimaryButton
                label={authMode}
                onPress={handleSubmitAuth}
                loading={loading}
                style={{ marginTop: 4 }}
              />
            </View>
          </GlassCard>
        )}

        <GlassCard>
          <View style={styles.sectionHeader}>
            <View style={[styles.iconBadge, { backgroundColor: Palette.ochreSoft }]}>
              <SymbolView
                name={{ ios: 'bell.badge.fill', android: 'notifications', web: 'notifications' }}
                tintColor={Palette.ochre}
                size={13}
              />
            </View>
            <Text style={styles.cardTitle}>Reminders & Notifications</Text>
          </View>
          {session ? (
            <View style={{ gap: 12 }}>
              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleLabel}>In-App Reminders</Text>
                  <Text style={styles.toggleSub}>Show upcoming deadlines in your Notifications feed</Text>
                </View>
                <Switch
                  value={notifPrefs.in_app_enabled}
                  onValueChange={(val) => saveNotifPrefs({ ...notifPrefs, in_app_enabled: val })}
                  trackColor={{ false: Palette.surfaceMuted, true: Palette.primary }}
                />
              </View>
              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleLabel}>Push Notifications</Text>
                  <Text style={styles.toggleSub}>Receive mobile alerts for bills & events</Text>
                </View>
                <Switch
                  value={notifPrefs.push_enabled}
                  onValueChange={(val) => saveNotifPrefs({ ...notifPrefs, push_enabled: val })}
                  trackColor={{ false: Palette.surfaceMuted, true: Palette.primary }}
                />
              </View>
              <View style={{ gap: 8 }}>
                <Text style={styles.toggleSub}>Remind me:</Text>
                <View style={styles.pillWrap}>
                  {REMINDER_OPTIONS.map((opt) => (
                    <GlassPill
                      key={opt.key}
                      label={opt.label}
                      active={notifPrefs.default_reminders.includes(opt.key)}
                      onPress={() => toggleReminderOffset(opt.key)}
                    />
                  ))}
                </View>
              </View>
              <PrimaryButton
                label="View Notifications Feed"
                variant="secondary"
                onPress={() => router.push('/notifications')}
              />
            </View>
          ) : (
            <Text style={styles.cardSub}>Sign in to customize your reminder schedule.</Text>
          )}
        </GlassCard>

        <GlassCard>
          <View style={styles.sectionHeader}>
            <View style={[styles.iconBadge, { backgroundColor: Palette.sageSoft }]}>
              <SymbolView
                name={{ ios: 'lock.shield.fill', android: 'security', web: 'security' }}
                tintColor={Palette.sage}
                size={13}
              />
            </View>
            <Text style={styles.cardTitle}>Privacy & PIPEDA Controls</Text>
          </View>
          <Text style={styles.listItem}>• Metadata-only Gmail discovery until you approve a sender</Text>
          <Text style={styles.listItem}>• Raw email bodies are processed in memory and never stored</Text>
          <Text style={styles.listItem}>• Obligations stay private unless explicitly shared</Text>

          {session ? (
            <View style={styles.privacyActions}>
              <PrimaryButton
                label="Export My Data (JSON)"
                variant="secondary"
                onPress={handleExportData}
                loading={exporting}
              />
              {!showDeleteConfirm ? (
                <PrimaryButton
                  label="Delete Account & All Data"
                  variant="danger"
                  onPress={() => setShowDeleteConfirm(true)}
                />
              ) : (
                <View style={styles.deleteConfirmBox}>
                  <Text style={styles.deleteWarn}>
                    This permanently revokes Gmail access and deletes all obligations, senders, and
                    account records. Type <Text style={styles.boldText}>{userEmail}</Text> to confirm:
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder={userEmail}
                    placeholderTextColor={Palette.inkFaint}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={deleteConfirmEmail}
                    onChangeText={setDeleteConfirmEmail}
                  />
                  <View style={styles.pillRow}>
                    <PrimaryButton
                      label="Cancel"
                      variant="secondary"
                      onPress={() => {
                        setShowDeleteConfirm(false);
                        setDeleteConfirmEmail('');
                      }}
                      style={{ flex: 1 }}
                    />
                    <PrimaryButton
                      label="Confirm Delete"
                      variant="danger"
                      onPress={handleDeleteAccount}
                      loading={deleting}
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              )}
            </View>
          ) : null}
        </GlassCard>
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.sectionGap },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  eyebrow: { fontSize: 13, fontWeight: '600', color: Palette.inkMuted, marginBottom: 2 },
  heading: { fontSize: 32, fontWeight: '700', color: Palette.ink, letterSpacing: -0.8 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 8 },
  iconBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: Palette.ink, letterSpacing: -0.25 },
  cardSub: { fontSize: 13.5, color: Palette.inkMuted, lineHeight: 20, marginBottom: 14 },
  boldText: { fontWeight: '700', color: Palette.ink },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: Palette.inkInverse, fontSize: 18, fontWeight: '700' },
  profileInfo: { flex: 1, gap: 2 },
  profileEmail: { fontSize: 15.5, fontWeight: '700', color: Palette.ink, letterSpacing: -0.2 },
  profileMeta: { fontSize: 12.5, color: Palette.inkMuted },
  inviteBox: { marginBottom: 12 },
  pillRow: { flexDirection: 'row', gap: 8 },
  hhContent: { gap: 4 },
  hhName: { fontSize: 17, fontWeight: '700', color: Palette.ink, letterSpacing: -0.3 },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
  },
  memberAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Palette.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberAvatarText: { fontSize: 12, fontWeight: '700', color: Palette.ink },
  memberEmail: { flex: 1, fontSize: 13.5, fontWeight: '600', color: Palette.ink },
  memberRole: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.inkMuted,
    textTransform: 'capitalize',
  },
  inviteForm: { marginTop: 12, gap: 10 },
  pendingInvite: { fontSize: 12.5, color: Palette.inkMuted, marginTop: 2 },
  input: {
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    backgroundColor: Palette.surfaceMuted,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
    color: Palette.ink,
  },
  listItem: { fontSize: 13.5, color: Palette.inkSecondary, lineHeight: 22 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  toggleLabel: { fontSize: 14.5, fontWeight: '600', color: Palette.ink },
  toggleSub: { fontSize: 12.5, color: Palette.inkMuted, marginTop: 1 },
  pillWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  privacyActions: { marginTop: 14, gap: 10 },
  deleteConfirmBox: {
    gap: 10,
    padding: 12,
    borderRadius: Radii.md,
    backgroundColor: Palette.crimsonSoft,
  },
  deleteWarn: { fontSize: 12.5, color: Palette.crimson, lineHeight: 18 },
});
