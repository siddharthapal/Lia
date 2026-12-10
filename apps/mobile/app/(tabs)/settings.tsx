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
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { Session } from '@supabase/supabase-js';

import {
  GlassBackground,
  GlassCard,
  GlassPill,
  GlassSegment,
  LuminousCard,
  PrimaryButton,
} from '@/components/ui/Glass';
import { Fonts, Palette, Radii, Spacing } from '@/constants/theme';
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
        title: 'Lia PIPEDA Data Export',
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
        Alert.alert('Welcome to Lia', 'Your account is created and signed in.');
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
          <View style={styles.statusChip}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: session
                    ? Palette.secondaryContainer
                    : pendingConfirmationEmail
                      ? Palette.meshSand
                      : Palette.outlineVariant,
                },
              ]}
            />
            <Text style={styles.statusText}>
              {session ? 'Signed In' : pendingConfirmationEmail ? 'Verify Email' : 'Guest'}
            </Text>
          </View>
        </View>

        {session ? (
          <>
            {/* Account Card */}
            <GlassCard>
              <LuminousCard style={styles.profileRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials}</Text>
                </View>
                <View style={styles.profileInfo}>
                  <Text style={styles.profileEmail} numberOfLines={1}>
                    {userEmail}
                  </Text>
                  <Text style={styles.profileMeta}>Canada · America/Toronto · Free Plan</Text>
                </View>
              </LuminousCard>

              <PrimaryButton
                label="Sign Out"
                variant="danger"
                onPress={handleSignOut}
                style={{ marginTop: 12 }}
              />
            </GlassCard>

            {/* Gmail & Senders Card */}
            <GlassCard>
              <View style={styles.sectionHeader}>
                <View style={styles.cobaltBadge}>
                  <SymbolView
                    name={{ ios: 'envelope.fill', android: 'mail', web: 'mail' }}
                    tintColor={Palette.onSecondary}
                    size={16}
                  />
                </View>
                <Text style={styles.cardTitle}>Gmail & Senders</Text>
              </View>
              <Text style={styles.cardSub}>
                Connect Gmail accounts separately from sign-in and approve only the senders you want
                Lia to read.
              </Text>
              <PrimaryButton
                label="Manage Gmail & Senders"
                onPress={() => router.push('/gmail-senders')}
              />
            </GlassCard>

            {/* Household Card */}
            <GlassCard>
              <View style={styles.sectionHeader}>
                <View style={styles.cobaltBadge}>
                  <SymbolView
                    name={{ ios: 'person.2.fill', android: 'group', web: 'group' }}
                    tintColor={Palette.onSecondary}
                    size={16}
                  />
                </View>
                <Text style={styles.cardTitle}>Household</Text>
              </View>

              {incomingInvites.map((inv) => (
                <View key={inv.id} style={styles.inviteBox}>
                  <Text style={styles.cardSub}>
                    Invited to join{' '}
                    <Text style={styles.boldWhite}>{inv.households?.name || 'a household'}</Text>
                  </Text>
                  <View style={styles.pillRow}>
                    <GlassPill
                      label="Accept"
                      active
                      onPress={() => handleRespondInvite(inv.id, 'accept')}
                    />
                    <GlassPill
                      label="Decline"
                      tone="light"
                      onPress={() => handleRespondInvite(inv.id, 'reject')}
                    />
                  </View>
                </View>
              ))}

              {currentHousehold?.household ? (
                <View style={{ gap: 12 }}>
                  <LuminousCard style={{ gap: 10 }}>
                    <View>
                      <Text style={styles.hhName}>{currentHousehold.household.name}</Text>
                      <Text style={styles.hhMeta}>
                        {currentHousehold.role} · {currentHousehold.household.timezone} ·{' '}
                        {(currentHousehold.members ?? []).length} member
                        {(currentHousehold.members ?? []).length === 1 ? '' : 's'}
                      </Text>
                    </View>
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
                  </LuminousCard>

                  {currentHousehold.role === 'owner' ? (
                    <View style={{ gap: 10 }}>
                      <TextInput
                        style={styles.input}
                        placeholder="Invite partner by email"
                        placeholderTextColor={Palette.outline}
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
                    placeholderTextColor={Palette.outline}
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

            {/* Reminders & Notifications Card */}
            <GlassCard>
              <View style={styles.sectionHeader}>
                <LinearGradient
                  colors={[Palette.meshSand, Palette.error]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.cobaltBadge}>
                  <SymbolView
                    name={{ ios: 'bell.badge.fill', android: 'notifications', web: 'notifications' }}
                    tintColor={Palette.onError}
                    size={16}
                  />
                </LinearGradient>
                <Text style={styles.cardTitle}>Reminders & Notifications</Text>
              </View>

              <View style={{ gap: 12 }}>
                <LuminousCard style={styles.toggleCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.toggleLabel}>In-App Reminders</Text>
                    <Text style={styles.toggleSub}>Show upcoming deadlines in Notifications</Text>
                  </View>
                  <Switch
                    value={notifPrefs.in_app_enabled}
                    onValueChange={(val) => saveNotifPrefs({ ...notifPrefs, in_app_enabled: val })}
                    trackColor={{ false: Palette.surfaceContainer, true: Palette.secondary }}
                    thumbColor={Palette.surfaceLowest}
                  />
                </LuminousCard>

                <LuminousCard style={styles.toggleCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.toggleLabel}>Push Notifications</Text>
                    <Text style={styles.toggleSub}>Receive mobile alerts for bills & events</Text>
                  </View>
                  <Switch
                    value={notifPrefs.push_enabled}
                    onValueChange={(val) => saveNotifPrefs({ ...notifPrefs, push_enabled: val })}
                    trackColor={{ false: Palette.surfaceContainer, true: Palette.secondary }}
                    thumbColor={Palette.surfaceLowest}
                  />
                </LuminousCard>

                <View style={{ gap: 8 }}>
                  <Text style={styles.cardSubCompact}>Remind me:</Text>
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
            </GlassCard>
          </>
        ) : pendingConfirmationEmail ? (
          <GlassCard>
            <View style={styles.sectionHeader}>
              <View style={styles.cobaltBadge}>
                <SymbolView
                  name={{ ios: 'envelope.badge.fill', android: 'mail', web: 'mail' }}
                  tintColor={Palette.onSecondary}
                  size={16}
                />
              </View>
              <Text style={styles.cardTitle}>Check Your Inbox</Text>
            </View>
            <Text style={styles.cardSub}>
              We sent a confirmation link to{' '}
              <Text style={styles.boldWhite}>{pendingConfirmationEmail}</Text>. Tap the link in your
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
                  placeholderTextColor={Palette.outline}
                  value={fullName}
                  onChangeText={setFullName}
                />
              ) : null}

              <TextInput
                style={styles.input}
                placeholder="Email address"
                placeholderTextColor={Palette.outline}
                autoCapitalize="none"
                keyboardType="email-address"
                value={email}
                onChangeText={setEmail}
              />
              <TextInput
                style={styles.input}
                placeholder="Password (min 6 characters)"
                placeholderTextColor={Palette.outline}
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

        {/* Privacy & PIPEDA Controls Card */}
        <GlassCard>
          <View style={styles.sectionHeader}>
            <View style={styles.cobaltBadge}>
              <SymbolView
                name={{ ios: 'lock.shield.fill', android: 'security', web: 'security' }}
                tintColor={Palette.onSecondary}
                size={16}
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
                <LuminousCard tone="error" style={{ gap: 10 }}>
                  <Text style={styles.deleteWarn}>
                    This permanently revokes Gmail access and deletes all obligations, senders, and
                    account records. Type <Text style={{ fontFamily: Fonts.bodyBold }}>{userEmail}</Text> to confirm:
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder={userEmail}
                    placeholderTextColor={Palette.outline}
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
                </LuminousCard>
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
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.lg },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.secondaryContainer,
  },
  heading: {
    fontFamily: Fonts.display,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.3,
    color: Palette.onBackground,
    marginTop: 2,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: Radii.pill,
    backgroundColor: 'rgba(29, 78, 216, 0.80)',
    borderWidth: 1,
    borderColor: 'rgba(219, 234, 254, 0.50)',
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontFamily: Fonts.bodySemiBold, fontSize: 12, color: Palette.onSecondary },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  cobaltBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Palette.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontFamily: Fonts.title, fontSize: 17, color: Palette.onBackground },
  cardSub: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Palette.secondaryContainer,
    lineHeight: 20,
    marginBottom: 14,
  },
  cardSubCompact: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.secondaryContainer,
  },
  boldWhite: { fontFamily: Fonts.bodyBold, color: Palette.onBackground },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Palette.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontFamily: Fonts.title, color: Palette.onSecondary, fontSize: 18 },
  profileInfo: { flex: 1, gap: 2 },
  profileEmail: { fontFamily: Fonts.bodySemiBold, fontSize: 15, color: Palette.onSurface },
  profileMeta: { fontFamily: Fonts.body, fontSize: 13, color: Palette.onSecondaryContainer },
  inviteBox: { marginBottom: 12 },
  pillRow: { flexDirection: 'row', gap: 8 },
  hhName: { fontFamily: Fonts.title, fontSize: 17, color: Palette.onSurface },
  hhMeta: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Palette.onSecondaryContainer,
    marginTop: 2,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(29, 78, 216, 0.20)',
  },
  memberAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Palette.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberAvatarText: { fontFamily: Fonts.bodySemiBold, fontSize: 12, color: Palette.onSecondary },
  memberEmail: { flex: 1, fontFamily: Fonts.body, fontSize: 14, color: Palette.onSurface },
  memberRole: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.onSecondaryContainer,
    textTransform: 'capitalize',
  },
  pendingInvite: { fontFamily: Fonts.body, fontSize: 12.5, color: Palette.secondaryContainer },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.65)',
    backgroundColor: Palette.surfaceLowest95,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Palette.onSurface,
  },
  listItem: {
    fontFamily: Fonts.body,
    fontSize: 13.5,
    color: Palette.secondaryContainer,
    lineHeight: 21,
  },
  toggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  toggleLabel: { fontFamily: Fonts.bodySemiBold, fontSize: 14.5, color: Palette.onSurface },
  toggleSub: { fontFamily: Fonts.body, fontSize: 12.5, color: Palette.onSecondaryContainer, marginTop: 2 },
  pillWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  privacyActions: { marginTop: 14, gap: 10 },
  deleteWarn: { fontFamily: Fonts.body, fontSize: 13, color: Palette.error, lineHeight: 19 },
});
