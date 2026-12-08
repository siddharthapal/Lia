import { useCallback, useEffect, useRef, useState } from 'react';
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
import { useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';

import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';
import { apiRequest } from '@/lib/api';

interface GmailConnection {
  id: string;
  email_address: string;
  sync_status: string;
  last_synced_at: string | null;
}

interface GmailStatus {
  connected: boolean;
  connection: GmailConnection | null;
  connections: GmailConnection[];
}

interface SenderItem {
  id: string;
  connection_id?: string;
  inbox_email?: string | null;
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
  const queryClient = useQueryClient();
  const [gmailStatus, setGmailStatus] = useState<GmailStatus | null>(null);
  const [senders, setSenders] = useState<SenderItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'excluded'>('all');
  const [selectedInboxId, setSelectedInboxId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [loadingLabel, setLoadingLabel] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<'scan' | 'discover' | 'other' | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const loading = loadingLabel !== null;

  const stopProgress = useCallback(() => {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
  }, []);

  const pollBackendProgress = useCallback(
    (action: 'discover' | 'scan') => {
      stopProgress();
      progressTimerRef.current = setInterval(async () => {
        try {
          const res = await apiRequest<{ pct: number; stage: string }>(`/progress/${action}`);
          if (res.pct > 0) {
            setProgress(res.pct);
            setLoadingLabel(res.stage);
          }
        } catch {
          // ignore transient poll errors
        }
      }, 450);
    },
    [stopProgress]
  );

  useEffect(() => () => stopProgress(), [stopProgress]);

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
    setLoadingLabel('Opening Google...');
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
      setLoadingLabel(null);
    }
  }

  async function handleDiscoverSenders(searchQuery?: string) {
    setActiveAction('discover');
    setProgress(5);
    setLoadingLabel(
      searchQuery ? `Searching Gmail for "${searchQuery}"...` : 'Listing recent & bill emails...'
    );
    pollBackendProgress('discover');
    try {
      const url = searchQuery
        ? `/senders/discover?q=${encodeURIComponent(searchQuery)}`
        : '/senders/discover';
      const res = await apiRequest<{ discovered_count: number }>(url, {
        method: 'POST',
      });
      stopProgress();
      setProgress(100);
      setLoadingLabel('Senders ready!');
      await loadData();
      if (!searchQuery) {
        Alert.alert(
          'Senders Found',
          `Found ${res.discovered_count} recent senders. Approve the ones you want LifeAdmin to track, then tap "Scan Approved Emails".`
        );
      }
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Discovery failed');
    } finally {
      stopProgress();
      setLoadingLabel(null);
      setActiveAction(null);
      setProgress(0);
    }
  }

  async function handleScanApprovedEmails() {
    if (approvedCount === 0) {
      Alert.alert('No Approved Senders', 'Approve at least one sender below first.');
      return;
    }
    setActiveAction('scan');
    setProgress(8);
    try {
      setLoadingLabel('Checking for new emails...');
      await apiRequest('/gmail/sync', { method: 'POST' });

      setProgress(30);
      setLoadingLabel('Analyzing approved emails...');
      pollBackendProgress('scan');
      const res = await apiRequest<{
        processed: number;
        obligations_created: number;
        obligations_updated: number;
        needs_review: number;
        duplicates: number;
      }>('/intelligence/process', { method: 'POST' });

      stopProgress();
      setProgress(100);
      setLoadingLabel('Done!');
      queryClient.invalidateQueries({ queryKey: ['review-queue'] });
      queryClient.invalidateQueries({ queryKey: ['important-emails'] });
      await loadData();

      Alert.alert(
        'Inbox Scan Complete',
        `Reviewed ${res.processed} approved emails.\n• ${res.obligations_created} new items added\n• ${res.obligations_updated} items updated\n• ${res.needs_review} waiting for your confirmation`,
        [
          { text: 'Stay Here', style: 'cancel' },
          { text: 'View on Home', onPress: () => router.replace('/(tabs)') },
        ]
      );
    } catch (err) {
      Alert.alert('Scan Error', err instanceof Error ? err.message : 'Could not scan emails');
    } finally {
      stopProgress();
      setLoadingLabel(null);
      setActiveAction(null);
      setProgress(0);
    }
  }

  async function handleDisconnect(conn?: GmailConnection) {
    const label = conn?.email_address ?? 'this Gmail account';
    Alert.alert(
      'Disconnect Gmail?',
      `Stop syncing ${label}? Existing obligations will stay in your history.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            setLoadingLabel('Disconnecting...');
            try {
              const qs = conn?.id ? `?connection_id=${conn.id}` : '';
              await apiRequest(`/gmail/disconnect${qs}`, { method: 'DELETE' });
              if (conn?.id && selectedInboxId === conn.id) setSelectedInboxId(null);
              await loadData();
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Disconnect failed');
            } finally {
              setLoadingLabel(null);
            }
          },
        },
      ]
    );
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
    setLoadingLabel('Adding sender...');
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
      setLoadingLabel(null);
    }
  }

  const connections = gmailStatus?.connections ?? (gmailStatus?.connection ? [gmailStatus.connection] : []);

  const filteredSenders = senders.filter((s) => {
    if (selectedInboxId && s.connection_id !== selectedInboxId) return false;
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
            {connections.length > 0
              ? `Connected Inboxes (${connections.length})`
              : 'Connect Your Gmail'}
          </Text>
          <Text style={styles.cardSub}>
            Stage 1 scans sender metadata only. Only senders you explicitly approve will ever have
            their email bodies processed by AI.
          </Text>

          {connections.length > 0 ? (
            <View style={styles.btnCol}>
              {/* Connected Gmail Accounts List */}
              {connections.map((conn) => (
                <View key={conn.id} style={styles.accountRow}>
                  <View style={styles.accountLeft}>
                    <View style={styles.connectedDot} />
                    <Text style={styles.accountEmail} numberOfLines={1}>
                      {conn.email_address}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => handleDisconnect(conn)}
                    disabled={loading}
                    style={styles.disconnectMini}>
                    <Text style={styles.disconnectMiniText}>Remove</Text>
                  </Pressable>
                </View>
              ))}

              <Pressable
                style={({ pressed }) => [styles.primaryBtnOuter, pressed && { opacity: 0.8 }]}
                onPress={handleScanApprovedEmails}
                disabled={loading}>
                <LinearGradient colors={['#0284C7', '#4F46E5']} style={styles.primaryBtn}>
                  {activeAction === 'scan' ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator color="#FFFFFF" size="small" />
                      <Text style={styles.primaryText}>Scanning...</Text>
                    </View>
                  ) : (
                    <Text style={styles.primaryText}>Scan Approved Emails</Text>
                  )}
                </LinearGradient>
              </Pressable>

              <View style={styles.btnRow}>
                <Pressable
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    { flex: 1 },
                    pressed && { opacity: 0.75 },
                  ]}
                  onPress={() => handleDiscoverSenders()}
                  disabled={loading}>
                  {activeAction === 'discover' ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator color="#0284C7" size="small" />
                      <Text style={styles.secondaryText}>Finding...</Text>
                    </View>
                  ) : (
                    <Text style={styles.secondaryText}>Find Senders</Text>
                  )}
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.addAccountBtn,
                    { flex: 1 },
                    pressed && { opacity: 0.75 },
                  ]}
                  onPress={handleConnectGmail}
                  disabled={loading}>
                  <Text style={styles.addAccountText}>+ Add Gmail</Text>
                </Pressable>
              </View>

              {loading && (activeAction === 'scan' || activeAction === 'discover') ? (
                <View style={styles.progressPanel}>
                  <View style={styles.progressHeader}>
                    <Text style={styles.progressStage} numberOfLines={1}>
                      {loadingLabel}
                    </Text>
                    <Text style={styles.progressPct}>{progress}%</Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <LinearGradient
                      colors={['#0284C7', '#4F46E5']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[styles.progressBar, { width: `${progress}%` }]}
                    />
                  </View>
                </View>
              ) : null}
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
          {connections.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}>
              <GlassPill
                label="All Inboxes"
                active={selectedInboxId === null}
                onPress={() => setSelectedInboxId(null)}
              />
              {connections.map((c) => (
                <GlassPill
                  key={c.id}
                  label={c.email_address.split('@')[0]}
                  active={selectedInboxId === c.id}
                  onPress={() => setSelectedInboxId(c.id)}
                />
              ))}
            </ScrollView>
          ) : null}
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

          <View style={styles.manualRow}>
            <TextInput
              style={[styles.input, { flex: 1, marginBottom: 0 }]}
              placeholder="Search senders (e.g. Rogers, Hydro)..."
              placeholderTextColor="#94A3B8"
              value={search}
              onChangeText={setSearch}
            />
            {search.trim().length >= 2 ? (
              <Pressable
                style={styles.searchGmailBtn}
                onPress={() => handleDiscoverSenders(search.trim())}
                disabled={loading}>
                <Text style={styles.searchGmailText}>Search Gmail</Text>
              </Pressable>
            ) : null}
          </View>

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
                    {connections.length > 1 && sender.inbox_email
                      ? ` • via ${sender.inbox_email.split('@')[0]}`
                      : ''}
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
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
  },
  accountLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  connectedDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#059669' },
  accountEmail: { fontSize: 13, fontWeight: '700', color: '#0F172A', flex: 1 },
  disconnectMini: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(220, 38, 38, 0.08)',
  },
  disconnectMiniText: { fontSize: 12, fontWeight: '700', color: '#DC2626' },
  addAccountBtn: {
    backgroundColor: 'rgba(14, 165, 233, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(2, 132, 199, 0.35)',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  addAccountText: { color: '#0369A1', fontWeight: '700', fontSize: 14 },
  primaryBtnOuter: { borderRadius: 12, overflow: 'hidden' },
  primaryBtn: { paddingVertical: 13, paddingHorizontal: 14, alignItems: 'center' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progressPanel: {
    marginTop: 4,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
    gap: 8,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  progressStage: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  progressPct: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0284C7',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(148, 163, 184, 0.25)',
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: 999,
  },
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
  searchGmailBtn: {
    backgroundColor: '#0284C7',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
  },
  searchGmailText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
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
