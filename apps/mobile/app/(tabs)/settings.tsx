import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { Session } from '@supabase/supabase-js';

import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';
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

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const [session, setSession] = useState<Session | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);
  const [householdName, setHouseholdName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [currentHousehold, setCurrentHousehold] = useState<HouseholdResponse | null>(null);
  const [incomingInvites, setIncomingInvites] = useState<IncomingInvite[]>([]);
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
      const [hh, inv] = await Promise.all([
        apiRequest<HouseholdResponse>('/households/current'),
        apiRequest<{ invitations: IncomingInvite[] }>('/households/invitations/mine'),
      ]);
      setCurrentHousehold(hh);
      setIncomingInvites(inv.invitations ?? []);
    } catch {
      // Backend may be offline during UI-only testing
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
    if (authMode === 'signup') {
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
        // Email confirmation is enabled in Supabase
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
          { paddingTop: insets.top + 14, paddingBottom: 110 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.kicker}>ACCOUNT & PRIVACY</Text>
            <Text style={styles.heading}>Settings</Text>
          </View>
          <GlassPill
            label={session ? 'Signed In' : pendingConfirmationEmail ? 'Verify Email' : 'Guest'}
            dotColor={session ? '#059669' : pendingConfirmationEmail ? '#D97706' : '#64748B'}
          />
        </View>

        {/* STATE 1: SIGNED IN */}
        {session ? (
          <>
            <GlassCard accentColor="#059669">
              <View style={styles.profileRow}>
                <LinearGradient colors={['#0284C7', '#4F46E5']} style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials}</Text>
                </LinearGradient>
                <View style={styles.profileInfo}>
                  <Text style={styles.profileEmail}>{userEmail}</Text>
                  <Text style={styles.profileMeta}>Canada (America/Toronto) • Free Plan</Text>
                </View>
              </View>

              <Pressable style={styles.signOutBtn} onPress={handleSignOut}>
                <Text style={styles.signOutText}>Sign Out</Text>
              </Pressable>
            </GlassCard>

            <GlassCard accentColor="#0284C7">
              <Text style={styles.cardTitle}>Gmail & Sender Controls</Text>
              <Text style={styles.cardSub}>
                Connect Gmail separately from sign-in and choose which senders LifeAdmin may read.
              </Text>
              <Pressable
                style={styles.primaryWrap}
                onPress={() => router.push('/gmail-senders')}>
                <LinearGradient
                  colors={['#0284C7', '#4F46E5']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.primaryBtn}>
                  <Text style={styles.primaryText}>Manage Gmail & Senders</Text>
                </LinearGradient>
              </Pressable>
            </GlassCard>

            <GlassCard accentColor="#7C3AED">
              <Text style={styles.cardTitle}>Household</Text>
              {incomingInvites.map((inv) => (
                <View key={inv.id} style={styles.hhBox}>
                  <Text style={styles.cardSub}>
                    Invited to join <Text style={styles.boldEmail}>{inv.households?.name || 'a household'}</Text>
                  </Text>
                  <View style={styles.modeRow}>
                    <GlassPill
                      label="Accept"
                      dotColor="#059669"
                      onPress={() => handleRespondInvite(inv.id, 'accept')}
                    />
                    <GlassPill
                      label="Decline"
                      dotColor="#DC2626"
                      onPress={() => handleRespondInvite(inv.id, 'reject')}
                    />
                  </View>
                </View>
              ))}
              {currentHousehold?.household ? (
                <View style={styles.hhBox}>
                  <Text style={styles.hhName}>{currentHousehold.household.name}</Text>
                  <Text style={styles.cardSub}>
                    Role: {currentHousehold.role?.toUpperCase()} • {currentHousehold.household.timezone} •{' '}
                    {(currentHousehold.members ?? []).length} member(s)
                  </Text>
                  {(currentHousehold.members ?? []).map((m) => (
                    <Text key={m.user_id} style={styles.listItem}>
                      • {m.users?.email || m.user_id} ({m.role})
                    </Text>
                  ))}
                  {currentHousehold.role === 'owner' ? (
                    <View style={{ marginTop: 10 }}>
                      <TextInput
                        style={styles.input}
                        placeholder="Invite partner by email..."
                        placeholderTextColor="#94A3B8"
                        autoCapitalize="none"
                        keyboardType="email-address"
                        value={inviteEmail}
                        onChangeText={setInviteEmail}
                      />
                      <Pressable
                        style={styles.secondaryBtn}
                        onPress={handleInviteMember}
                        disabled={loading}>
                        <Text style={styles.secondaryText}>Send Household Invite</Text>
                      </Pressable>
                      {(currentHousehold.invitations ?? []).map((inv) => (
                        <Text key={inv.id} style={styles.listItem}>
                          Pending invite: {inv.invited_email}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : (
                <>
                  <Text style={styles.cardSub}>
                    Create a household to coordinate shared bills and school events later.
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Household name (e.g., Pal Family)"
                    placeholderTextColor="#94A3B8"
                    value={householdName}
                    onChangeText={setHouseholdName}
                  />
                  <Pressable
                    style={styles.primaryWrap}
                    onPress={handleCreateHousehold}
                    disabled={loading}>
                    <LinearGradient
                      colors={['#7C3AED', '#4F46E5']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={styles.primaryBtn}>
                      <Text style={styles.primaryText}>
                        {loading ? 'Creating...' : 'Create Household'}
                      </Text>
                    </LinearGradient>
                  </Pressable>
                </>
              )}
            </GlassCard>
          </>
        ) : pendingConfirmationEmail ? (
          /* STATE 2: AWAITING EMAIL CONFIRMATION */
          <GlassCard accentColor="#D97706">
            <View style={styles.confirmHeader}>
              <SymbolView
                name={{ ios: 'envelope.badge.fill', android: 'mail', web: 'mail' }}
                tintColor="#D97706"
                size={26}
              />
              <Text style={styles.cardTitle}>Check Your Inbox</Text>
            </View>
            <Text style={styles.cardSub}>
              We sent a confirmation link to{' '}
              <Text style={styles.boldEmail}>{pendingConfirmationEmail}</Text>. Tap the link in your
              email, then sign in below.
            </Text>
            <Pressable
              style={styles.secondaryBtn}
              onPress={() => {
                setPendingConfirmationEmail(null);
                setAuthMode('signin');
              }}>
              <Text style={styles.secondaryText}>Back to Sign In</Text>
            </Pressable>
          </GlassCard>
        ) : (
          /* STATE 3: SIGNED OUT (CLEAN SIGN IN / SIGN UP FORM) */
          <GlassCard accentColor="#0284C7">
            <View style={styles.modeRow}>
              <GlassPill
                label="Sign In"
                active={authMode === 'signin'}
                onPress={() => setAuthMode('signin')}
              />
              <GlassPill
                label="Create Account"
                active={authMode === 'signup'}
                onPress={() => setAuthMode('signup')}
              />
            </View>

            <Text style={styles.cardTitle}>
              {authMode === 'signin' ? 'Welcome Back' : 'Create LifeAdmin Account'}
            </Text>
            <Text style={styles.cardSub}>
              App authentication is separate from Gmail mailbox OAuth.
            </Text>

            {authMode === 'signup' ? (
              <TextInput
                style={styles.input}
                placeholder="Full name (optional)"
                placeholderTextColor="#94A3B8"
                value={fullName}
                onChangeText={setFullName}
              />
            ) : null}

            <TextInput
              style={styles.input}
              placeholder="Email address"
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />
            <TextInput
              style={styles.input}
              placeholder="Password (min 6 characters)"
              placeholderTextColor="#94A3B8"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />

            <Pressable style={styles.primaryWrap} onPress={handleSubmitAuth} disabled={loading}>
              <LinearGradient
                colors={['#0284C7', '#4F46E5']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.primaryBtn}>
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryText}>
                    {authMode === 'signin' ? 'Sign In' : 'Create Account'}
                  </Text>
                )}
              </LinearGradient>
            </Pressable>
          </GlassCard>
        )}

        <GlassCard>
          <Text style={styles.cardTitle}>Privacy & Upcoming Modules</Text>
          <Text style={styles.listItem}>• Explicit Gmail OAuth Connection (Sprint 2)</Text>
          <Text style={styles.listItem}>• Metadata-Only Sender Discovery & Allowlist</Text>
          <Text style={styles.listItem}>• Household Invitations & Explicit Sharing</Text>
          <Text style={styles.listItem}>• PIPEDA Data Export & Account Deletion</Text>
        </GlassCard>
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 14 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: '#0284C7' },
  heading: { fontSize: 30, fontWeight: '800', color: '#0F172A', letterSpacing: -0.5 },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 14, paddingLeft: 6 },
  cardTitle: { fontSize: 17, fontWeight: '700', color: '#0F172A', paddingLeft: 6, marginBottom: 4 },
  cardSub: { fontSize: 13, color: '#475569', paddingLeft: 6, marginBottom: 12, lineHeight: 19 },
  boldEmail: { fontWeight: '700', color: '#0F172A' },
  confirmHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 6, marginBottom: 6 },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 6 },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  profileInfo: { flex: 1 },
  profileEmail: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  profileMeta: { fontSize: 12, color: '#475569', marginTop: 2 },
  hhBox: { paddingLeft: 6 },
  hhName: { fontSize: 18, fontWeight: '700', color: '#0F172A', marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: '#0F172A',
    marginBottom: 10,
  },
  primaryWrap: { borderRadius: 12, overflow: 'hidden', marginTop: 4 },
  primaryBtn: { paddingVertical: 14, alignItems: 'center' },
  primaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  secondaryText: { color: '#0F172A', fontWeight: '600', fontSize: 15 },
  signOutBtn: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(220, 38, 38, 0.08)',
  },
  signOutText: { color: '#DC2626', fontWeight: '700', fontSize: 14 },
  listItem: { fontSize: 14, color: '#334155', lineHeight: 22, paddingLeft: 6 },
});
