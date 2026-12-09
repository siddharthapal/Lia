import { useCallback, useEffect, useRef, useState } from 'react';
import {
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
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';

import {
  BackButton,
  GlassBackground,
  GlassCard,
  GlassPill,
  GlassSegment,
  PrimaryButton,
} from '@/components/ui/Glass';
import { Palette, Radii, Spacing } from '@/constants/theme';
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

const SENDER_FILTERS = ['All', 'Pending', 'Approved', 'Excluded'] as const;
type SenderFilterLabel = (typeof SENDER_FILTERS)[number];

export default function GmailSendersScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [gmailStatus, setGmailStatus] = useState<GmailStatus | null>(null);
  const [senders, setSenders] = useState<SenderItem[]>([]);
  const [filter, setFilter] = useState<SenderFilterLabel>('All');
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
      const apiFilter = filter.toLowerCase();
      const [statusResp, sendersResp] = await Promise.all([
        apiRequest<GmailStatus>('/gmail/status'),
        apiRequest<{ senders: SenderItem[] }>(
          `/senders${apiFilter !== 'all' ? `?status=${apiFilter}` : ''}`
        ),
      ]);
      setGmailStatus(statusResp);
      setSenders(sendersResp.senders ?? []);
    } catch {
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
      setLoadingLabel(null);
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
      queryClient.invalidateQueries({ queryKey: ['obligations'] });
      queryClient.invalidateQueries({ queryKey: ['calendar'] });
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

  const connections =
    gmailStatus?.connections ?? (gmailStatus?.connection ? [gmailStatus.connection] : []);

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
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
        </View>

        <View>
          <Text style={styles.eyebrow}>Privacy-First Inbox</Text>
          <Text style={styles.heading}>Gmail & Senders</Text>
        </View>

        <GlassCard>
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
                    style={({ pressed }) => [styles.disconnectMini, pressed && { opacity: 0.7 }]}>
                    <Text style={styles.disconnectMiniText}>Remove</Text>
                  </Pressable>
                </View>
              ))}

              <PrimaryButton
                label={activeAction === 'scan' ? 'Scanning...' : 'Scan Approved Emails'}
                onPress={handleScanApprovedEmails}
                loading={activeAction === 'scan'}
                disabled={loading}
              />

              <View style={styles.btnRow}>
                <PrimaryButton
                  label={activeAction === 'discover' ? 'Finding...' : 'Find Senders'}
                  variant="secondary"
                  onPress={() => handleDiscoverSenders()}
                  loading={activeAction === 'discover'}
                  disabled={loading}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  label="+ Add Gmail"
                  variant="secondary"
                  onPress={handleConnectGmail}
                  disabled={loading}
                  style={{ flex: 1 }}
                />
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
                    <View style={[styles.progressBar, { width: `${progress}%` }]} />
                  </View>
                </View>
              ) : null}
            </View>
          ) : (
            <PrimaryButton
              label="Authorize Gmail (Read-Only)"
              onPress={handleConnectGmail}
              loading={loading}
            />
          )}
        </GlassCard>

        <GlassCard>
          <View style={styles.listHeader}>
            <Text style={styles.cardTitle}>Sender Allowlist</Text>
            <Text style={styles.countBadge}>{approvedCount} approved</Text>
          </View>

          {connections.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.inboxRow}>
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

          <View style={{ marginVertical: 10 }}>
            <GlassSegment options={SENDER_FILTERS} value={filter} onChange={setFilter} />
          </View>

          <View style={styles.manualRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Search senders (e.g. Rogers, Hydro)"
              placeholderTextColor={Palette.inkFaint}
              value={search}
              onChangeText={setSearch}
            />
            {search.trim().length >= 2 ? (
              <Pressable
                style={({ pressed }) => [styles.actionChipBtn, pressed && { opacity: 0.75 }]}
                onPress={() => handleDiscoverSenders(search.trim())}
                disabled={loading}>
                <Text style={styles.actionChipText}>Search Gmail</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.manualRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Add sender manually (bills@rogers.com)"
              placeholderTextColor={Palette.inkFaint}
              autoCapitalize="none"
              keyboardType="email-address"
              value={manualEmail}
              onChangeText={setManualEmail}
            />
            <Pressable
              style={({ pressed }) => [styles.actionChipBtn, pressed && { opacity: 0.75 }]}
              onPress={handleAddManual}>
              <Text style={styles.actionChipText}>Add</Text>
            </Pressable>
          </View>

          {filteredSenders.length === 0 ? (
            <Text style={styles.emptyText}>
              No senders here yet. Connect Gmail and tap Find Senders.
            </Text>
          ) : (
            filteredSenders.map((sender, idx) => (
              <View key={sender.id} style={[styles.senderRow, idx === 0 && styles.senderRowFirst]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.senderName} numberOfLines={1}>
                    {sender.display_name || sender.email_address}
                  </Text>
                  <Text style={styles.senderMeta} numberOfLines={2}>
                    {sender.email_address} · {sender.message_count} msgs
                    {connections.length > 1 && sender.inbox_email
                      ? ` · ${sender.inbox_email.split('@')[0]}`
                      : ''}
                    {sender.permission?.assigned_category
                      ? ` · ${sender.permission.assigned_category}`
                      : ''}
                  </Text>
                </View>
                <View style={styles.actionPills}>
                  <GlassPill
                    label="Approve"
                    active={sender.permission?.status === 'approved'}
                    dotColor={Palette.sage}
                    onPress={() => handlePermission(sender.id, 'approved')}
                  />
                  <GlassPill
                    label="Exclude"
                    active={sender.permission?.status === 'excluded'}
                    dotColor={Palette.crimson}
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
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.sectionGap },
  topBar: { flexDirection: 'row', justifyContent: 'flex-start' },
  eyebrow: { fontSize: 13, fontWeight: '600', color: Palette.inkMuted, marginBottom: 2 },
  heading: { fontSize: 30, fontWeight: '700', color: Palette.ink, letterSpacing: -0.7 },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: Palette.ink, letterSpacing: -0.25 },
  countBadge: { fontSize: 12.5, fontWeight: '600', color: Palette.inkMuted },
  cardSub: { fontSize: 13.5, color: Palette.inkMuted, lineHeight: 20, marginTop: 4, marginBottom: 14 },
  btnCol: { gap: 10 },
  btnRow: { flexDirection: 'row', gap: 10 },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: Radii.md,
    backgroundColor: Palette.surfaceMuted,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  accountLeft: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 },
  connectedDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Palette.sage },
  accountEmail: { fontSize: 13.5, fontWeight: '600', color: Palette.ink, flex: 1 },
  disconnectMini: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: Palette.crimsonSoft,
  },
  disconnectMiniText: { fontSize: 12, fontWeight: '700', color: Palette.crimson },
  progressPanel: {
    marginTop: 4,
    padding: 12,
    borderRadius: Radii.md,
    backgroundColor: Palette.surfaceMuted,
    borderWidth: 1,
    borderColor: Palette.border,
    gap: 8,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  progressStage: { flex: 1, fontSize: 13, fontWeight: '600', color: Palette.inkSecondary },
  progressPct: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.ink,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 5,
    borderRadius: 999,
    backgroundColor: Palette.hairline,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: Palette.primary,
  },
  inboxRow: { flexDirection: 'row', gap: 6, paddingVertical: 2 },
  input: {
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    backgroundColor: Palette.surfaceMuted,
    borderRadius: Radii.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    color: Palette.ink,
  },
  manualRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 10 },
  actionChipBtn: {
    backgroundColor: Palette.primary,
    paddingHorizontal: 14,
    paddingVertical: 11.5,
    borderRadius: Radii.md,
  },
  actionChipText: { color: Palette.inkInverse, fontWeight: '600', fontSize: 13.5 },
  emptyText: { fontSize: 13.5, color: Palette.inkMuted, lineHeight: 20, marginTop: 4 },
  senderRow: {
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
    gap: 9,
  },
  senderRowFirst: { borderTopWidth: 0, paddingTop: 6 },
  senderName: { fontSize: 14.5, fontWeight: '600', color: Palette.ink, letterSpacing: -0.15 },
  senderMeta: { fontSize: 12.5, color: Palette.inkMuted, marginTop: 2, lineHeight: 17 },
  actionPills: { flexDirection: 'row', gap: 8 },
});
