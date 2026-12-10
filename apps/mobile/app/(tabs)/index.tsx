import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ObligationRow } from '@/components/ObligationRow';
import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import {
  AnimatedScalePressable,
  GlassBackground,
  GlassCard,
  GlassPill,
  GlassSegment,
  LuminousCard,
  QuickAddButton,
} from '@/components/ui/Glass';
import { Fonts, Palette, Radii, Spacing } from '@/constants/theme';
import { apiRequest, getApiHealth } from '@/lib/api';
import { hapticSelection } from '@/lib/haptics';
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
    provider_name?: string | null;
  };
}

const SCOPE_OPTIONS = ['All', 'Mine', 'Shared'] as const;

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { selectedMemberId, setSelectedMemberId } = useUIStore();
  const [statFilter, setStatFilter] = useState<'none' | 'overdue' | 'week'>('none');
  const [upcomingExpanded, setUpcomingExpanded] = useState(false);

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
            tintColor={Palette.onBackground}
            refreshing={obligationsQuery.isRefetching}
            onRefresh={() => {
              queryClient.invalidateQueries({ queryKey: ['obligations'] });
              queryClient.invalidateQueries({ queryKey: ['review-queue'] });
            }}
          />
        }>
        {/* Header: Date + Alata Title + Synced + Notifications + Quick Add */}
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.dateEyebrow}>{todayLabel}</Text>
            <Text style={styles.heading}>Lia</Text>
          </View>
          <View style={styles.headerRight}>
            <View style={styles.statusChip}>
              <View
                style={[
                  styles.liveDot,
                  {
                    backgroundColor: isOnline ? Palette.secondaryContainer : Palette.errorContainer,
                  },
                ]}
              />
              <Text style={styles.liveText}>{isOnline ? 'Synced' : 'Offline'}</Text>
            </View>
            <AnimatedScalePressable
              onPress={() => router.push('/notifications')}
              scaleTo={0.92}
              haptic
              accessibilityLabel="Notifications"
              style={styles.bellBtn}>
              <SymbolView
                name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
                tintColor={Palette.onBackground}
                size={18}
              />
              {unreadNotifs > 0 ? <View style={styles.bellDot} /> : null}
            </AnimatedScalePressable>
            <QuickAddButton onPress={() => router.push('/quick-add')} />
          </View>
        </View>

        {/* Segmented Scope Filter */}
        <GlassSegment
          options={SCOPE_OPTIONS}
          value={scopeValue}
          onChange={(val) =>
            setSelectedMemberId(val === 'Mine' ? 'me' : val === 'Shared' ? 'shared' : null)
          }
        />

        <SyncStatusBanner />

        {/* 3-Tile Color-Coded Summary Stats Glass Card */}
        <GlassCard style={styles.summaryCard} padded={false}>
          <View style={styles.summaryRow}>
            <AnimatedScalePressable
              style={{ flex: 1 }}
              scaleTo={0.96}
              onPress={() => {
                hapticSelection();
                setStatFilter((prev) => (prev === 'overdue' ? 'none' : 'overdue'));
              }}>
              <LuminousCard
                tone="error"
                style={[
                  styles.statTile,
                  statFilter === 'overdue' && styles.statTileSelected,
                ]}>
                <Text style={[styles.statValue, { color: Palette.error }]}>
                  {summary?.overdue_count ?? 0}
                </Text>
                <Text style={[styles.statLabel, { color: Palette.onErrorContainer }]}>Overdue</Text>
              </LuminousCard>
            </AnimatedScalePressable>

            <AnimatedScalePressable
              style={{ flex: 1 }}
              scaleTo={0.96}
              onPress={() => {
                hapticSelection();
                setStatFilter((prev) => (prev === 'week' ? 'none' : 'week'));
              }}>
              <LuminousCard
                tone="ice"
                style={[
                  styles.statTile,
                  statFilter === 'week' && styles.statTileSelected,
                ]}>
                <Text style={[styles.statValue, { color: Palette.onSecondaryContainer }]}>
                  {summary?.due_this_week ?? 0}
                </Text>
                <Text style={[styles.statLabel, { color: Palette.onSecondaryContainer }]}>
                  This Week
                </Text>
              </LuminousCard>
            </AnimatedScalePressable>

            <AnimatedScalePressable
              style={{ flex: 1 }}
              scaleTo={0.96}
              haptic
              onPress={() => router.push('/(tabs)/bills')}>
              <LuminousCard tone="ice" style={styles.statTile}>
                <Text
                  style={[styles.statValueMoney, { color: Palette.onSecondaryContainer }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit>
                  {formatMoney(summary?.due_this_month_cad ?? 0)}
                </Text>
                <Text style={[styles.statLabel, { color: Palette.onSecondaryContainer }]}>
                  Due Month
                </Text>
              </LuminousCard>
            </AnimatedScalePressable>
          </View>
        </GlassCard>

        {/* In-Place Filtered: Due This Week */}
        {statFilter === 'week' ? (
          <GlassCard>
            <View style={styles.sectionHeaderBetween}>
              <View style={styles.sectionHeader}>
                <View style={styles.cobaltBadge}>
                  <SymbolView
                    name={{ ios: 'clock.fill', android: 'schedule', web: 'schedule' }}
                    tintColor={Palette.onSecondary}
                    size={16}
                  />
                </View>
                <Text style={styles.cardTitle}>Due This Week</Text>
              </View>
              <GlassPill label="Show All" tone="ice" onPress={() => setStatFilter('none')} />
            </View>
            {dueThisWeekItems.length === 0 ? (
              <Text style={styles.emptyText}>Nothing due in the next 7 days.</Text>
            ) : (
              dueThisWeekItems.map((ob) => (
                <ObligationRow
                  key={ob.id}
                  obligation={ob}
                  onPrimaryAction={handleObligationAction}
                />
              ))
            )}
          </GlassCard>
        ) : null}

        {/* Needs Confirmation Glass Card */}
        {reviewItems.length > 0 ? (
          <GlassCard>
            <View style={styles.sectionHeaderBetween}>
              <View style={styles.sectionHeader}>
                <View style={styles.cobaltBadge}>
                  <SymbolView
                    name={{ ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }}
                    tintColor={Palette.onSecondary}
                    size={16}
                  />
                </View>
                <Text style={styles.cardTitle}>Needs Confirmation</Text>
              </View>
              <View style={styles.iceCountPill}>
                <Text style={styles.iceCountText}>{reviewItems.length} new</Text>
              </View>
            </View>

            <View style={{ gap: 10 }}>
              {reviewItems.map((item) => (
                <View key={item.id} style={{ gap: 10 }}>
                  <LuminousCard tone="ice">
                    <Text style={styles.reviewTitle}>
                      {item.extracted_payload.title || 'Untitled item'}
                    </Text>
                    <Text style={styles.reviewMeta}>
                      From Gmail · {item.extracted_payload.provider_name || item.extraction_type}
                      {item.extracted_payload.due_date
                        ? ` · Due ${item.extracted_payload.due_date}`
                        : ''}
                    </Text>
                  </LuminousCard>
                  <View style={styles.actionRow}>
                    <GlassPill
                      label="Confirm"
                      active
                      onPress={() => handleReviewAction(item.id, 'confirm')}
                    />
                    <GlassPill
                      label="Dismiss"
                      tone="light"
                      onPress={() => handleReviewAction(item.id, 'dismiss')}
                    />
                  </View>
                </View>
              ))}
            </View>
          </GlassCard>
        ) : null}

        {/* Needs Attention Glass Card */}
        {statFilter !== 'week' && attentionItems.length > 0 ? (
          <GlassCard>
            <View style={styles.sectionHeaderBetween}>
              <View style={styles.sectionHeader}>
                <LinearGradient
                  colors={[Palette.meshSand, Palette.error]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.cobaltBadge}>
                  <SymbolView
                    name={{ ios: 'bolt.fill', android: 'bolt', web: 'bolt' }}
                    tintColor={Palette.onError}
                    size={16}
                  />
                </LinearGradient>
                <Text style={styles.cardTitle}>Needs Attention</Text>
              </View>
              {statFilter === 'overdue' ? (
                <GlassPill label="Show All" tone="ice" onPress={() => setStatFilter('none')} />
              ) : (
                <View style={styles.errorCountPill}>
                  <Text style={styles.errorCountText}>{attentionItems.length} overdue</Text>
                </View>
              )}
            </View>
            {attentionItems.map((ob) => (
              <ObligationRow
                key={ob.id}
                obligation={ob}
                onPrimaryAction={handleObligationAction}
              />
            ))}
          </GlassCard>
        ) : null}

        {/* Upcoming Summary Strip / Expandable Glass Card */}
        {statFilter === 'none' ? (
          <GlassCard>
            <Pressable
              style={styles.upcomingStrip}
              onPress={() => {
                hapticSelection();
                setUpcomingExpanded((prev) => !prev);
              }}>
              <View style={styles.sectionHeader}>
                <View style={styles.cobaltBadge}>
                  <SymbolView
                    name={{ ios: 'calendar.badge.clock', android: 'upcoming', web: 'upcoming' }}
                    tintColor={Palette.onSecondary}
                    size={16}
                  />
                </View>
                <Text style={styles.cardTitle}>Upcoming</Text>
              </View>
              <View style={styles.upcomingRight}>
                <View style={styles.iceCountPill}>
                  <Text style={styles.iceCountText}>{upcomingItems.length}</Text>
                </View>
                <SymbolView
                  name={{
                    ios: upcomingExpanded ? 'chevron.down' : 'chevron.right',
                    android: upcomingExpanded ? 'expand_more' : 'chevron_right',
                    web: upcomingExpanded ? 'expand_more' : 'chevron_right',
                  }}
                  tintColor={Palette.secondaryContainer}
                  size={14}
                />
              </View>
            </Pressable>

            {upcomingExpanded ? (
              <Animated.View
                entering={FadeInDown.duration(200)}
                exiting={FadeOutUp.duration(140)}
                style={{ marginTop: 12 }}>
                {upcomingItems.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>
                      You're all caught up. Scan your approved Gmail senders to surface upcoming
                      bills, appointments, and deadlines.
                    </Text>
                    <GlassPill
                      label="Open Gmail & Senders"
                      active
                      onPress={() => router.push('/gmail-senders')}
                    />
                  </View>
                ) : (
                  upcomingItems.map((ob) => (
                    <ObligationRow
                      key={ob.id}
                      obligation={ob}
                      onPrimaryAction={handleObligationAction}
                    />
                  ))
                )}
              </Animated.View>
            ) : null}
          </GlassCard>
        ) : null}
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.lg },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dateEyebrow: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.1,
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
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  liveText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.onSecondary,
  },
  bellBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellDot: {
    position: 'absolute',
    top: 10,
    right: 11,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Palette.meshRose,
  },
  summaryCard: { padding: 12 },
  summaryRow: { flexDirection: 'row', gap: 8 },
  statTile: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
  },
  statTileSelected: {
    borderWidth: 2,
    borderColor: Palette.surfaceLowest,
  },
  statValue: {
    fontFamily: Fonts.headline,
    fontSize: 24,
    lineHeight: 30,
    fontVariant: ['tabular-nums'],
  },
  statValueMoney: {
    fontFamily: Fonts.headline,
    fontSize: 20,
    lineHeight: 30,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    marginTop: 2,
  },
  sectionHeaderBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cobaltBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Palette.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontFamily: Fonts.title,
    fontSize: 17,
    lineHeight: 22,
    color: Palette.onBackground,
  },
  iceCountPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    backgroundColor: Palette.secondaryContainer,
  },
  iceCountText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.onSecondaryContainer,
    fontVariant: ['tabular-nums'],
  },
  errorCountPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    backgroundColor: Palette.errorContainer,
  },
  errorCountText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.error,
    fontVariant: ['tabular-nums'],
  },
  reviewTitle: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 15,
    color: Palette.onSurface,
  },
  reviewMeta: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Palette.onSecondaryContainer,
    marginTop: 3,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  upcomingStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  upcomingRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emptyBox: { gap: 12, alignItems: 'flex-start' },
  emptyText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.secondaryContainer,
  },
});
