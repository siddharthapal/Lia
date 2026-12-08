import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ObligationRow } from '@/components/ObligationRow';
import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import { GlassBackground, GlassCard, GlassPill, GlassSegment } from '@/components/ui/Glass';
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

  const scopeValue =
    selectedMemberId === 'me' ? 'Mine' : selectedMemberId === 'shared' ? 'Shared' : 'All';

  const healthQuery = useQuery({ queryKey: ['api-health'], queryFn: getApiHealth });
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
  const upcomingItems = allObs.filter((o) => isActive(o) && !o.is_overdue);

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
          { paddingTop: insets.top + 14, paddingBottom: 110 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={obligationsQuery.isRefetching}
            onRefresh={() => {
              queryClient.invalidateQueries({ queryKey: ['obligations'] });
              queryClient.invalidateQueries({ queryKey: ['review-queue'] });
            }}
          />
        }>
        {/* Clean Header */}
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.kicker}>HOUSEHOLD COMMAND CENTER</Text>
            <Text style={styles.heading}>LifeAdmin</Text>
          </View>
          <View style={styles.liveBadge}>
            <View style={[styles.liveDot, { backgroundColor: isOnline ? '#059669' : '#DC2626' }]} />
            <Text style={styles.liveText}>{isOnline ? 'Live' : 'Offline'}</Text>
          </View>
        </View>

        {/* Unified Segmented Control */}
        <GlassSegment
          options={SCOPE_OPTIONS}
          value={scopeValue}
          onChange={(val) =>
            setSelectedMemberId(val === 'Mine' ? 'me' : val === 'Shared' ? 'shared' : null)
          }
        />

        <SyncStatusBanner />

        {/* 3-Metric Summary Strip */}
        <GlassCard>
          <View style={styles.summaryRow}>
            <Pressable style={styles.statBox} onPress={() => router.push('/(tabs)/tasks')}>
              <Text style={[styles.statValue, (summary?.overdue_count ?? 0) > 0 && { color: '#DC2626' }]}>
                {summary?.overdue_count ?? 0}
              </Text>
              <Text style={styles.statLabel}>Overdue</Text>
            </Pressable>
            <View style={styles.divider} />
            <Pressable style={styles.statBox} onPress={() => router.push('/(tabs)/calendar')}>
              <Text style={styles.statValue}>{summary?.due_this_week ?? 0}</Text>
              <Text style={styles.statLabel}>Due This Week</Text>
            </Pressable>
            <View style={styles.divider} />
            <Pressable style={styles.statBox} onPress={() => router.push('/(tabs)/bills')}>
              <Text style={[styles.statValue, { color: '#059669' }]}>
                {formatMoney(summary?.due_this_month_cad ?? 0).replace('.00', '')}
              </Text>
              <Text style={styles.statLabel}>Bills (CAD)</Text>
            </Pressable>
          </View>
        </GlassCard>

        {/* Progressive Disclosure: Only show Needs Review when items exist */}
        {reviewItems.length > 0 ? (
          <GlassCard accentColor="#DB2777">
            <View style={styles.sectionHeader}>
              <SymbolView
                name={{ ios: 'sparkles', android: 'circle', web: 'circle' }}
                tintColor="#DB2777"
                size={16}
              />
              <Text style={styles.cardTitle}>Needs Confirmation ({reviewItems.length})</Text>
            </View>
            {reviewItems.map((item) => (
              <View key={item.id} style={styles.reviewRow}>
                <Text style={styles.reviewTitle}>
                  {item.extracted_payload.title || 'Untitled item'}
                </Text>
                <Text style={styles.reviewMeta}>
                  {item.extraction_type.toUpperCase()} • {Math.round(item.confidence_score * 100)}% match
                  {item.extracted_payload.due_date ? ` • Due ${item.extracted_payload.due_date}` : ''}
                </Text>
                <View style={styles.actionRow}>
                  <GlassPill
                    label="Confirm"
                    dotColor="#059669"
                    onPress={() => handleReviewAction(item.id, 'confirm')}
                  />
                  <GlassPill
                    label="Dismiss"
                    dotColor="#DC2626"
                    onPress={() => handleReviewAction(item.id, 'dismiss')}
                  />
                </View>
              </View>
            ))}
          </GlassCard>
        ) : null}

        {/* Overdue / Attention Required */}
        {attentionItems.length > 0 ? (
          <GlassCard accentColor="#DC2626">
            <View style={styles.sectionHeader}>
              <SymbolView
                name={{ ios: 'exclamationmark.circle.fill', android: 'error', web: 'error' }}
                tintColor="#DC2626"
                size={16}
              />
              <Text style={styles.cardTitle}>Needs Attention ({attentionItems.length})</Text>
            </View>
            {attentionItems.map((ob) => (
              <ObligationRow key={ob.id} obligation={ob} onPrimaryAction={handleObligationAction} />
            ))}
          </GlassCard>
        ) : null}

        {/* Upcoming Responsibilities */}
        <GlassCard accentColor="#0284C7">
          <View style={styles.sectionHeader}>
            <SymbolView
              name={{ ios: 'calendar.badge.clock', android: 'event', web: 'event' }}
              tintColor="#0284C7"
              size={16}
            />
            <Text style={styles.cardTitle}>Upcoming ({upcomingItems.length})</Text>
          </View>
          {upcomingItems.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>
                You're all caught up! Connect & scan approved Gmail senders in Settings to discover
                upcoming bills, appointments, and tasks.
              </Text>
              <GlassPill label="Scan Gmail" dotColor="#0284C7" onPress={() => router.push('/gmail-senders')} />
            </View>
          ) : (
            upcomingItems.map((ob) => (
              <ObligationRow key={ob.id} obligation={ob} onPrimaryAction={handleObligationAction} />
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
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: '#0284C7', marginBottom: 2 },
  heading: { fontSize: 30, fontWeight: '800', color: '#0F172A', letterSpacing: -0.5 },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 4 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  liveText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statBox: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontSize: 22, fontWeight: '800', color: '#0F172A', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  divider: { width: 1, height: 30, backgroundColor: 'rgba(148, 163, 184, 0.30)' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, paddingLeft: 4 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  emptyBox: { gap: 10, paddingLeft: 4, alignItems: 'flex-start' },
  emptyText: { fontSize: 14, lineHeight: 20, color: '#475569' },
  reviewRow: {
    paddingVertical: 10,
    paddingLeft: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.28)',
    gap: 4,
  },
  reviewTitle: { fontSize: 15, fontWeight: '600', color: '#0F172A' },
  reviewMeta: { fontSize: 12, color: '#64748B' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
});
