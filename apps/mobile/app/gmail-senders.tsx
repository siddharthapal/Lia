import { useCallback, useEffect, useState } from 'react';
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
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';

import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';
import { apiRequest } from '@/lib/api';

interface GmailStatus {
  connected: boolean;
  connection: {
    id: string;
    email_address: string;
    sync_status: string;
    last_synced_at: string | null;
  } | null;
}

interface SenderItem {
  id: string;
  email_address: string;
  display_name: string | null;
  message_count: number;
  suggested_category: string | null;
  permission: {
    status: 'pending' | 'approved' | 'excluded' | 'removed';
    assigned_category: string | null;
  };
}

export default function GmailSendersScreen() {
  const insets = useSafeAreaInsets();
  const [gmailStatus, setGmailStatus] = useState<GmailStatus | null>(null);
  const [senders, setSenders] = useState<SenderItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'excluded'>('all');
  const [search, setSearch] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [statusResp, sendersResp] = await Promise.all([
        apiRequest<GmailStatus>('/gmail/status'),
        apiRequest<{ senders: SenderItem[] }>(
          `/senders${filter !== 'all' ? `?status=${filter}` : ''}`
        ),
      ]);
      setGmailStatus(statusResp);
      setSenders(sendersResp.senders ?? []);
    } catch (err) {
      // Unauthenticated or backend offline
    }
  }, [filter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleConnectGmail() {
    setLoading(true);
    try {
      const { auth_url } = await apiRequest<{ auth_url: string }>('/gmail/oauth/start', {
        method: 'POST',
      });
      await WebBrowser.openAuthSessionAsync(auth_url, 'lia://gmail-connected');
      await loadData();
    } catch (err) {
      Alert.alert(
        'Gmail OAuth Setup Needed',
        err instanceof Error ? err.message : 'Could not start Gmail OAuth'
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleDiscoverSenders() {
    setLoading(true);
    try {
      const res = await apiRequest<{ discovered_count: number }>('/senders/discover', {
        method: 'POST',
      });
      Alert.alert('Discovery Complete', `Scanned metadata for ${res.discovered_count} senders.`);
      await loadData();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Discovery failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleSyncNow() {
    setLoading(true);
    try {
      const res = await apiRequest<{ queued: number; skipped_unapproved: number }>('/gmail/sync', {
        method: 'POST',
      });
      Alert.alert(
        'Sync Complete',
        `Queued ${res.queued} approved messages. Skipped ${res.skipped_unapproved} unapproved.`
      );
      await loadData();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleDisconnect() {
    setLoading(true);
    try {
      await apiRequest('/gmail/disconnect', { method: 'DELETE' });
      await loadData();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Disconnect failed');
    } finally {
      setLoading(false);
    }
  }

  async function handlePermission(senderId: string, status: 'approved' | 'excluded') {
    try {
      await apiRequest(`/senders/${senderId}/permission`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadData();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Update failed');
    }
  }

  async function handleAddManual() {
    if (!manualEmail.trim()) return;
    setLoading(true);
    try {
      await apiRequest('/senders', {
        method: 'POST',
        body: JSON.stringify({ email_address: manualEmail.trim(), status: 'approved' }),
      });
      setManualEmail('');
      await loadData();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not add sender');
    } finally {
      setLoading(false);
    }
  }

  const filteredSenders = senders.filter((s) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      s.email_address.toLowerCase().includes(q) ||
      (s.display_name ?? '').toLowerCase().includes(q)
    );
  });

  const approvedCount = senders.filter((s) => s.permission?.status === 'approved').length;

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 14, paddingBottom: 48 },
        ]}>
        <View style={styles.topBar}>
          <GlassPill label="← Back" onPress={() => router.back()} />
        </View>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.kicker}>PRIVACY-FIRST INBOX</Text>
            <Text style={styles.heading}>Gmail & Senders</Text>
          </View>
        </View>

        <GlassCard accentColor="#0284C7">
          <Text style={styles.cardTitle}>
            {gmailStatus?.connected
              ? `Connected: ${gmailStatus.connection?.email_address}`
              : 'Connect Your Gmail'}
          </Text>
          <Text style={styles.cardSub}>
            Stage 1 scans sender metadata only. Only senders you explicitly approve will ever have
            their email bodies processed by AI. (Sender filtering is enforced at the LifeAdmin
            backend level.)
          </Text>

          {gmailStatus?.connected ? (
            <View style={styles.btnCol}>
              <Pressable
                style={({ pressed }) => [styles.primaryBtnOuter, pressed && { opacity: 0.8 }]}
                onPress={handleDiscoverSenders}
                disabled={loading}>
                <LinearGradient colors={['#0284C7', '#4F46E5']} style={styles.primaryBtn}>
                  {loading ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator color="#FFFFFF" size="small" />
                      <Text style={styles.primaryText}>Scanning Gmail Headers...</Text>
                    </View>
                  ) : (
                    <Text style={styles.primaryText}>Discover Senders</Text>
                  )}
                </LinearGradient>
              </Pressable>

              <View style={styles.btnRow}>
                <Pressable
                  style={({ pressed }) => [styles.secondaryBtn, { flex: 1 }, pressed && { opacity: 0.75 }]}
                  onPress={handleSyncNow}
                  disabled={loading}>
                  <Text style={styles.secondaryText}>Sync Now</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.dangerBtn, pressed && { opacity: 0.75 }]}
                  onPress={handleDisconnect}
                  disabled={loading}>
                  <Text style={styles.dangerText}>Disconnect</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable
              style={({ pressed }) => [styles.primaryBtnOuter, pressed && { opacity: 0.8 }]}
              onPress={handleConnectGmail}
              disabled={loading}>
              <LinearGradient colors={['#0284C7', '#4F46E5']} style={styles.primaryBtn}>
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryText}>Authorize Gmail (Read-Only)</Text>
                )}
              </LinearGradient>
            </Pressable>
          )}
        </GlassCard>

        <GlassCard accentColor="#7C3AED">
          <Text style={styles.cardTitle}>Sender Allowlist ({approvedCount} approved)</Text>
          <View style={styles.filterRow}>
            {(['all', 'pending', 'approved', 'excluded'] as const).map((f) => (
              <GlassPill
                key={f}
                label={f[0].toUpperCase() + f.slice(1)}
                active={filter === f}
                onPress={() => setFilter(f)}
              />
            ))}
          </View>

          <TextInput
            style={styles.input}
            placeholder="Search discovered senders..."
            placeholderTextColor="#94A3B8"
            value={search}
            onChangeText={setSearch}
          />

          <View style={styles.manualRow}>
            <TextInput
              style={[styles.input, { flex: 1, marginBottom: 0 }]}
              placeholder="Add sender manually (e.g. bills@rogers.com)"
              placeholderTextColor="#94A3B8"
              autoCapitalize="none"
              keyboardType="email-address"
              value={manualEmail}
              onChangeText={setManualEmail}
            />
            <Pressable style={styles.addBtn} onPress={handleAddManual}>
              <Text style={styles.addBtnText}>Add</Text>
            </Pressable>
          </View>

          {filteredSenders.length === 0 ? (
            <Text style={styles.emptyText}>
              No senders here yet. Connect Gmail and tap Discover Senders.
            </Text>
          ) : (
            filteredSenders.map((sender) => (
              <View key={sender.id} style={styles.senderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.senderName}>
                    {sender.display_name || sender.email_address}
                  </Text>
                  <Text style={styles.senderMeta}>
                    {sender.email_address} • {sender.message_count} msgs
                    {sender.permission?.assigned_category
                      ? ` • ${sender.permission.assigned_category}`
                      : ''}
                  </Text>
                </View>
                <View style={styles.actionPills}>
                  <GlassPill
                    label="Approve"
                    active={sender.permission?.status === 'approved'}
                    dotColor="#059669"
                    onPress={() => handlePermission(sender.id, 'approved')}
                  />
                  <GlassPill
                    label="Exclude"
                    active={sender.permission?.status === 'excluded'}
                    dotColor="#DC2626"
                    onPress={() => handlePermission(sender.id, 'excluded')}
                  />
                </View>
              </View>
            ))
          )}
        </GlassCard>
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 14 },
  topBar: { flexDirection: 'row', justifyContent: 'flex-start' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: '#0284C7' },
  heading: { fontSize: 28, fontWeight: '800', color: '#0F172A' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', paddingLeft: 6, marginBottom: 4 },
  cardSub: { fontSize: 13, color: '#475569', paddingLeft: 6, marginBottom: 12, lineHeight: 19 },
  btnCol: { gap: 10 },
  btnRow: { flexDirection: 'row', gap: 10 },
  primaryBtnOuter: { borderRadius: 12, overflow: 'hidden' },
  primaryBtn: { paddingVertical: 13, paddingHorizontal: 14, alignItems: 'center' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  primaryText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  secondaryBtn: {
    backgroundColor: 'rgba(255,255,255,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.35)',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  secondaryText: { color: '#0F172A', fontWeight: '600', fontSize: 14 },
  dangerBtn: {
    backgroundColor: 'rgba(220,38,38,0.1)',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  dangerText: { color: '#DC2626', fontWeight: '700', fontSize: 14 },
  filterRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginVertical: 10, paddingLeft: 6 },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.35)',
    backgroundColor: 'rgba(255,255,255,0.78)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    marginBottom: 10,
  },
  manualRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 12 },
  addBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
  },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  emptyText: { fontSize: 13, color: '#64748B', paddingLeft: 6 },
  senderRow: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148,163,184,0.22)',
    gap: 8,
  },
  senderName: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  senderMeta: { fontSize: 12, color: '#475569', marginTop: 2 },
  actionPills: { flexDirection: 'row', gap: 8 },
});
