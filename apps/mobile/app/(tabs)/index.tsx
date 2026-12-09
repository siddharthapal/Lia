import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ObligationRow } from '@/components/ObligationRow';
import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import { GlassBackground, GlassCard, GlassPill, GlassSegment } from '@/components/ui/Glass';
import { Palette, Radii, Spacing } from '@/constants/theme';
import { apiRequest, getApiHealth } from '@/lib/api';
import {
  fetchObligations,
  formatMoney,
  updateObligationStatus,
  type Obligation,
} from '@/lib/obligations';
import { useUIStore } from '@/store/uiStore';

interface ReviewItem {
  id: string;
  extraction_type: string;
  category: string;
  confidence_score: number;
  extracted_payload: {
    title?: string;
    due_date?: string | null;
    amount?: number | null;
    currency?: string;
  };
}

const SCOPE_OPTIONS = ['All', 'Mine', 'Shared'] as const;

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { selectedMemberId, setSelectedMemberId } = useUIStore();
  const [statFilter, setStatFilter] = useState<'none' | 'overdue' | 'week'>('none');

  const todayLabel = new Date().toLocaleDateString('en-CA', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const scopeValue =
    selectedMemberId === 'me' ? 'Mine' : selectedMemberId === 'shared' ? 'Shared' : 'All';

  const healthQuery = useQuery({ queryKey: ['api-health'], queryFn: getApiHealth });
  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiRequest<{ unread_count: number }>('/notifications'),
    retry: false,
  });
  const unreadNotifs = notifQuery.data?.unread_count ?? 0;
  const reviewQuery = useQuery({
    queryKey: ['review-queue'],
    queryFn: () => apiRequest<{ items: ReviewItem[]; total: number }>('/review-queue'),
    retry: false,
  });
  const apiScope =
    selectedMemberId === 'me' ? 'mine' : selectedMemberId === 'shared' ? 'shared' : 'all';

  const obligationsQuery = useQuery({
    queryKey: ['obligations', apiScope],
    queryFn: () => fetchObligations({ scope: apiScope }),
    retry: false,
  });

  const isOnline = healthQuery.data?.status === 'ok';
  const reviewItems = reviewQuery.data?.items ?? [];
  const allObs = obligationsQuery.data?.obligations ?? [];
  const summary = obligationsQuery.data?.summary;

  const isActive = (o: Obligation) => ['pending', 'in_progress'].includes(o.status);
  const attentionItems = allObs.filter((o) => isActive(o) && o.is_overdue);
  const dueThisWeekItems = allObs.filter(
    (o) => isActive(o) && o.days_until_due !== null && o.days_until_due >= 0 && o.days_until_due <= 7
  );
  const upcomingItems = allObs.filter(
    (o) => isActive(o) && !o.is_overdue && (o.days_until_due === null || o.days_until_due >= 0)
  );

  async function handleObligationAction(ob: Obligation) {
    try {
      const target = ob.type === 'bill' ? 'paid' : ob.type === 'renewal' ? 'handled' : 'completed';
      await updateObligationStatus(ob.id, target);
      queryClient.invalidateQueries({ queryKey: ['obligations'] });
      queryClient.invalidateQueries({ queryKey: ['calendar'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Action failed');
    }
  }

  async function handleReviewAction(id: string, action: 'confirm' | 'dismiss') {
    try {
      await apiRequest(`/extractions/${id}/${action}`, { method: 'POST' });
      queryClient.invalidateQueries({ queryKey: ['review-queue'] });
      queryClient.invalidateQueries({ queryKey: ['obligations'] });
      queryClient.invalidateQueries({ queryKey: ['calendar'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Action failed');
    }
  }

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16, paddingBottom: 112 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            tintColor={Palette.ink}
            refreshing={obligationsQuery.isRefetching}
            onRefresh={() => {
              queryClient.invalidateQueries({ queryKey: ['obligations'] });
              queryClient.invalidateQueries({ queryKey: ['review-queue'] });
            }}
          />
        }>
        {/* Editorial Header */}
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.dateEyebrow}>{todayLabel}</Text>
            <Text style={styles.heading}>LifeAdmin</Text>
          </View>
          <View style={styles.headerRight}>
            <View style={styles.statusChip}>
              <View
                style={[
                  styles.liveDot,
                  { backgroundColor: isOnline ? Palette.sage : Palette.crimson },
                ]}
              />
              <Text style={styles.liveText}>{isOnline ? 'Synced' : 'Offline'}</Text>
            </View>
            <Pressable
              onPress={() => router.push('/notifications')}
              style={({ pressed }) => [styles.bellBtn, pressed && { opacity: 0.65 }]}>
              <SymbolView
                name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
                tintColor={Palette.ink}
                size={16}
              />
              {unreadNotifs > 0 ? <View style={styles.bellDot} /> : null}
            </Pressable>
          </View>
        </View>

        {/* Household Scope Control */}
        <GlassSegment
          options={SCOPE_OPTIONS}
          value={scopeValue}
          onChange={(val) =>
            setSelectedMemberId(val === 'Mine' ? 'me' : val === 'Shared' ? 'shared' : null)
          }
        />

        <SyncStatusBanner />

        {/* 3-Metric Bento Briefing Strip */}
        <GlassCard style={styles.summaryCard} padded={false}>
          <View style={styles.summaryRow}>
            <Pressable
              style={[styles.statBox, statFilter === 'overdue' && styles.statBoxActive]}
              onPress={() => setStatFilter((prev) => (prev === 'overdue' ? 'none' : 'overdue'))}>
              <Text
                style={[
                  styles.statValue,
                  (summary?.overdue_count ?? 0) > 0 && { color: Palette.crimson },
                  statFilter === 'overdue' && styles.statValueActive,
                ]}>
                {summary?.overdue_count ?? 0}
              </Text>
              <Text
                style={[
                  styles.statLabel,
                  statFilter === 'overdue' && styles.statLabelActive,
                ]}>
                Overdue
              </Text>
            </Pressable>

            <View style={styles.divider} />

            <Pressable
              style={[styles.statBox, statFilter === 'week' && styles.statBoxActive]}
              onPress={() => setStatFilter((prev) => (prev === 'week' ? 'none' : 'week'))}>
              <Text
                style={[
                  styles.statValue,
                  statFilter === 'week' && styles.statValueActive,
                ]}>
                {summary?.due_this_week ?? 0}
              </Text>
              <Text
                style={[
                  styles.statLabel,
                  statFilter === 'week' && styles.statLabelActive,
                ]}>
                This Week
              </Text>
            </Pressable>

            <View style={styles.divider} />

            <Pressable style={styles.statBox} onPress={() => router.push('/(tabs)/bills')}>
              <Text style={[styles.statValue, { color: Palette.sage }]}>
                {formatMoney(summary?.due_this_month_cad ?? 0).replace('.00', '')}
              </Text>
              <Text style={styles.statLabel}>Due Month</Text>
            </Pressable>
          </View>
        </GlassCard>

        {/* Filtered In-Place: Due This Week */}
        {statFilter === 'week' ? (
          <GlassCard>
            <View style={styles.sectionHeaderBetween}>
              <View style={styles.sectionHeader}>
                <View style={[styles.iconBadge, { backgroundColor: Palette.indigoSoft }]}>
                  <SymbolView
                    name={{ ios: 'clock.fill', android: 'schedule', web: 'schedule' }}
                    tintColor={Palette.indigo}
                    size={13}
                  />
                </View>
                <Text style={styles.cardTitle}>Due This Week</Text>
                <Text style={styles.countBadge}>{dueThisWeekItems.length}</Text>
              </View>
              <GlassPill label="Show All" onPress={() => setStatFilter('none')} />
            </View>
            {dueThisWeekItems.length === 0 ? (
              <Text style={styles.emptyText}>Nothing due in the next 7 days.</Text>
            ) : (
              dueThisWeekItems.map((ob, idx) => (
                <ObligationRow
                  key={ob.id}
                  obligation={ob}
                  isFirst={idx === 0}
                  onPrimaryAction={handleObligationAction}
                />
              ))
            )}
          </GlassCard>
        ) : null}

        {/* Progressive Disclosure: Needs Confirmation */}
        {reviewItems.length > 0 ? (
          <GlassCard>
            <View style={styles.sectionHeader}>
              <View style={[styles.iconBadge, { backgroundColor: Palette.plumSoft }]}>
                <SymbolView
                  name={{ ios: 'sparkles', android: 'circle', web: 'circle' }}
                  tintColor={Palette.plum}
                  size={13}
                />
              </View>
              <Text style={styles.cardTitle}>Needs Confirmation</Text>
              <Text style={styles.countBadge}>{reviewItems.length}</Text>
            </View>
            {reviewItems.map((item, idx) => (
              <View key={item.id} style={[styles.reviewRow, idx === 0 && styles.reviewRowFirst]}>
                <Text style={styles.reviewTitle}>
                  {item.extracted_payload.title || 'Untitled item'}
                </Text>
                <Text style={styles.reviewMeta}>
                  {item.extraction_type} · {Math.round(item.confidence_score * 100)}% match
                  {item.extracted_payload.due_date ? ` · Due ${item.extracted_payload.due_date}` : ''}
                </Text>
                <View style={styles.actionRow}>
                  <GlassPill
                    label="Confirm"
                    active
                    onPress={() => handleReviewAction(item.id, 'confirm')}
                  />
                  <GlassPill
                    label="Dismiss"
                    onPress={() => handleReviewAction(item.id, 'dismiss')}
                  />
                </View>
              </View>
            ))}
          </GlassCard>
        ) : null}

        {/* Overdue / Needs Attention */}
        {statFilter !== 'week' && attentionItems.length > 0 ? (
          <GlassCard>
            <View style={styles.sectionHeaderBetween}>
              <View style={styles.sectionHeader}>
                <View style={[styles.iconBadge, { backgroundColor: Palette.crimsonSoft }]}>
                  <SymbolView
                    name={{ ios: 'exclamationmark.circle.fill', android: 'error', web: 'error' }}
                    tintColor={Palette.crimson}
                    size={13}
                  />
                </View>
                <Text style={styles.cardTitle}>Needs Attention</Text>
                <Text style={[styles.countBadge, { color: Palette.crimson }]}>
                  {attentionItems.length}
                </Text>
              </View>
              {statFilter === 'overdue' ? (
                <GlassPill label="Show All" onPress={() => setStatFilter('none')} />
              ) : null}
            </View>
            {attentionItems.map((ob, idx) => (
              <ObligationRow
                key={ob.id}
                obligation={ob}
                isFirst={idx === 0}
                onPrimaryAction={handleObligationAction}
              />
            ))}
          </GlassCard>
        ) : null}

        {/* Upcoming Responsibilities */}
        {statFilter === 'none' ? (
          <GlassCard>
            <View style={styles.sectionHeader}>
              <View style={[styles.iconBadge, { backgroundColor: Palette.sageSoft }]}>
                <SymbolView
                  name={{ ios: 'calendar.badge.clock', android: 'event', web: 'event' }}
                  tintColor={Palette.sage}
                  size={13}
                />
              </View>
              <Text style={styles.cardTitle}>Upcoming</Text>
              <Text style={styles.countBadge}>{upcomingItems.length}</Text>
            </View>
            {upcomingItems.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>
                  You're all caught up. Scan your approved Gmail senders to surface upcoming bills,
                  appointments, and deadlines.
                </Text>
                <GlassPill
                  label="Open Gmail & Senders"
                  active
                  onPress={() => router.push('/gmail-senders')}
                />
              </View>
            ) : (
              upcomingItems.map((ob, idx) => (
                <ObligationRow
                  key={ob.id}
                  obligation={ob}
                  isFirst={idx === 0}
                  onPrimaryAction={handleObligationAction}
                />
              ))
            )}
          </GlassCard>
        ) : null}
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.sectionGap },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  dateEyebrow: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.inkMuted,
    marginBottom: 2,
    letterSpacing: -0.1,
  },
  heading: {
    fontSize: 32,
    fontWeight: '700',
    color: Palette.ink,
    letterSpacing: -0.8,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    backgroundColor: Palette.surfaceElevated,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  bellBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Palette.surfaceElevated,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellDot: {
    position: 'absolute',
    top: 7,
    right: 8,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Palette.crimson,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  liveText: { fontSize: 12, fontWeight: '600', color: Palette.inkSecondary },
  summaryCard: { padding: 6 },
  summaryRow: { flexDirection: 'row', alignItems: 'center' },
  statBox: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    paddingVertical: 12,
    borderRadius: Radii.md,
  },
  statBoxActive: {
    backgroundColor: Palette.primary,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '700',
    color: Palette.ink,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.5,
  },
  statValueActive: {
    color: Palette.inkInverse,
  },
  statLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.inkMuted,
  },
  statLabelActive: {
    color: 'rgba(250, 250, 249, 0.78)',
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 32,
    backgroundColor: Palette.hairline,
  },
  sectionHeaderBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 8,
  },
  iconBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Palette.ink,
    letterSpacing: -0.25,
  },
  countBadge: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  emptyBox: { gap: 12, alignItems: 'flex-start', paddingTop: 4 },
  emptyText: { fontSize: 14, lineHeight: 21, color: Palette.inkMuted },
  reviewRow: {
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
    gap: 4,
  },
  reviewRowFirst: {
    borderTopWidth: 0,
    paddingTop: 4,
  },
  reviewTitle: { fontSize: 15, fontWeight: '600', color: Palette.ink, letterSpacing: -0.2 },
  reviewMeta: { fontSize: 12.5, color: Palette.inkMuted, textTransform: 'capitalize' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
});
