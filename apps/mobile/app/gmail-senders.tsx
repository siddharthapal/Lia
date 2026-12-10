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
  LuminousCard,
  PrimaryButton,
} from '@/components/ui/Glass';
import { Fonts, Palette, Radii, Spacing } from '@/constants/theme';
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
  const [showAddManual, setShowAddManual] = useState(false);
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
          `Found ${res.discovered_count} recent senders. Approve the ones you want Lia to track, then tap "Scan Approved Emails".`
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
      setShowAddManual(false);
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
                <LuminousCard key={conn.id} style={styles.accountRow}>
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
                </LuminousCard>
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
                <LuminousCard style={styles.progressPanel}>
                  <View style={styles.progressHeader}>
                    <Text style={styles.progressStage} numberOfLines={1}>
                      {loadingLabel}
                    </Text>
                    <Text style={styles.progressPct}>{progress}%</Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressBar, { width: `${progress}%` }]} />
                  </View>
                </LuminousCard>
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

        {/* Decluttered Sender Allowlist Glass Card */}
        <GlassCard>
          <View style={styles.listHeader}>
            <View>
              <Text style={styles.cardTitle}>Sender Allowlist</Text>
              <Text style={styles.countSub}>{approvedCount} approved</Text>
            </View>
            <GlassPill
              label={showAddManual ? 'Close' : '+ Add sender'}
              active={!showAddManual}
              onPress={() => setShowAddManual((v) => !v)}
            />
          </View>

          {showAddManual ? (
            <View style={styles.manualRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="bills@rogers.com"
                placeholderTextColor={Palette.outline}
                autoCapitalize="none"
                keyboardType="email-address"
                value={manualEmail}
                onChangeText={setManualEmail}
              />
              <Pressable
                style={({ pressed }) => [styles.actionChipBtn, pressed && { opacity: 0.78 }]}
                onPress={handleAddManual}>
                <Text style={styles.actionChipText}>Add</Text>
              </Pressable>
            </View>
          ) : null}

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
              placeholderTextColor={Palette.outline}
              value={search}
              onChangeText={setSearch}
            />
            {search.trim().length >= 2 ? (
              <Pressable
                style={({ pressed }) => [styles.actionChipBtn, pressed && { opacity: 0.78 }]}
                onPress={() => handleDiscoverSenders(search.trim())}
                disabled={loading}>
                <Text style={styles.actionChipText}>Search</Text>
              </Pressable>
            ) : null}
          </View>

          {filteredSenders.length === 0 ? (
            <Text style={styles.emptyText}>
              No senders here yet. Connect Gmail and tap Find Senders.
            </Text>
          ) : (
            <View style={{ gap: 8 }}>
              {filteredSenders.map((sender) => {
                const isApproved = sender.permission?.status === 'approved';
                const isExcluded = sender.permission?.status === 'excluded';
                return (
                  <LuminousCard
                    key={sender.id}
                    tone={isExcluded ? 'error' : 'ice'}
                    style={styles.senderCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.senderName} numberOfLines={1}>
                        {sender.display_name || sender.email_address}
                      </Text>
                      <Text style={styles.senderMeta} numberOfLines={2}>
                        {sender.email_address} · {sender.message_count} msgs
                        {connections.length > 1 && sender.inbox_email
                          ? ` · ${sender.inbox_email.split('@')[0]}`
                          : ''}
                      </Text>
                    </View>
                    <View style={styles.actionPills}>
                      <GlassPill
                        label={isApproved ? 'Approved' : 'Approve'}
                        active={isApproved}
                        tone="light"
                        onPress={() => handlePermission(sender.id, 'approved')}
                      />
                      <GlassPill
                        label={isExcluded ? 'Excluded' : 'Exclude'}
                        active={isExcluded}
                        tone="error"
                        onPress={() => handlePermission(sender.id, 'excluded')}
                      />
                    </View>
                  </LuminousCard>
                );
              })}
            </View>
          )}
        </GlassCard>
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.lg },
  topBar: { flexDirection: 'row', justifyContent: 'flex-start' },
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
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardTitle: { fontFamily: Fonts.title, fontSize: 17, color: Palette.onBackground },
  countSub: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.secondaryContainer,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  cardSub: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Palette.secondaryContainer,
    lineHeight: 20,
    marginTop: 4,
    marginBottom: 14,
  },
  btnCol: { gap: 10 },
  btnRow: { flexDirection: 'row', gap: 10 },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  accountLeft: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 },
  connectedDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: Palette.secondary },
  accountEmail: { fontFamily: Fonts.bodyMedium, fontSize: 14, color: Palette.onSurface, flex: 1 },
  disconnectMini: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: Radii.pill,
    backgroundColor: Palette.errorContainer,
    justifyContent: 'center',
  },
  disconnectMiniText: { fontFamily: Fonts.bodySemiBold, fontSize: 12, color: Palette.error },
  progressPanel: { gap: 8 },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  progressStage: { flex: 1, fontFamily: Fonts.bodySemiBold, fontSize: 13, color: Palette.onSurface },
  progressPct: {
    fontFamily: Fonts.bodyBold,
    fontSize: 13,
    color: Palette.secondary,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: Palette.surfaceContainer,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: Palette.secondary,
  },
  inboxRow: { flexDirection: 'row', gap: 8, paddingVertical: 4 },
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
  manualRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 12 },
  actionChipBtn: {
    minHeight: 44,
    backgroundColor: Palette.secondary,
    paddingHorizontal: 16,
    borderRadius: Radii.pill,
    justifyContent: 'center',
  },
  actionChipText: { fontFamily: Fonts.bodySemiBold, color: Palette.onSecondary, fontSize: 13.5 },
  emptyText: { fontFamily: Fonts.body, fontSize: 14, color: Palette.secondaryContainer, lineHeight: 20 },
  senderCard: { gap: 10 },
  senderName: { fontFamily: Fonts.bodySemiBold, fontSize: 15, color: Palette.onSurface },
  senderMeta: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Palette.onSecondaryContainer,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  actionPills: { flexDirection: 'row', gap: 8 },
});
