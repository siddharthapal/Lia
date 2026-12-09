import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ObligationRow } from '@/components/ObligationRow';
import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import { GlassBackground, GlassCard, GlassSegment } from '@/components/ui/Glass';
import { Palette, Radii, Spacing } from '@/constants/theme';
import {
  fetchObligations,
  formatMoney,
  updateObligationStatus,
  type Obligation,
} from '@/lib/obligations';

const BILL_VIEWS = ['Upcoming', 'Overdue', 'Renewals', 'Paid'] as const;
type BillView = (typeof BILL_VIEWS)[number];

export default function BillsScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [view, setView] = useState<BillView>('Upcoming');

  const billsQuery = useQuery({
    queryKey: ['obligations', 'bill'],
    queryFn: () => fetchObligations({ type: 'bill' }),
    retry: false,
  });
  const renewalsQuery = useQuery({
    queryKey: ['obligations', 'renewal'],
    queryFn: () => fetchObligations({ type: 'renewal' }),
    retry: false,
  });

  const bills = billsQuery.data?.obligations ?? [];
  const renewals = renewalsQuery.data?.obligations ?? [];
  const summary = billsQuery.data?.summary;

  const filtered: Obligation[] =
    view === 'Upcoming'
      ? bills.filter((b) => ['pending', 'in_progress'].includes(b.status) && !b.is_overdue)
      : view === 'Overdue'
        ? bills.filter((b) => b.is_overdue)
        : view === 'Renewals'
          ? renewals.filter((r) => ['pending', 'in_progress'].includes(r.status))
          : bills.filter((b) => b.status === 'paid');

  const overdueCount = bills.filter((b) => b.is_overdue).length;

  async function handlePrimary(ob: Obligation) {
    try {
      await updateObligationStatus(ob.id, ob.type === 'bill' ? 'paid' : 'handled');
      queryClient.invalidateQueries({ queryKey: ['obligations'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not update');
    }
  }

  const refreshing = billsQuery.isRefetching || renewalsQuery.isRefetching;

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
            refreshing={refreshing}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['obligations'] })}
          />
        }>
        <View>
          <Text style={styles.eyebrow}>Payments & Renewals</Text>
          <Text style={styles.heading}>Bills</Text>
        </View>

        <SyncStatusBanner />

        {/* Editorial Hero Card */}
        <GlassCard>
          <View style={styles.heroTopRow}>
            <Text style={styles.heroLabel}>DUE THIS MONTH · CAD</Text>
            <View
              style={[
                styles.heroBadge,
                { backgroundColor: overdueCount > 0 ? Palette.crimsonSoft : Palette.sageSoft },
              ]}>
              <Text
                style={[
                  styles.heroBadgeText,
                  { color: overdueCount > 0 ? Palette.crimson : Palette.sage },
                ]}>
                {overdueCount > 0
                  ? `${overdueCount} overdue`
                  : 'On track'}
              </Text>
            </View>
          </View>
          <Text style={styles.heroAmount}>{formatMoney(summary?.due_this_month_cad ?? 0)}</Text>
          <Text style={styles.heroSub}>
            Tracked privately from approved email notices — no bank logins required.
          </Text>
        </GlassCard>

        <GlassSegment
          options={BILL_VIEWS}
          value={view}
          onChange={setView}
          badges={overdueCount > 0 ? { Overdue: overdueCount } : undefined}
        />

        <GlassCard>
          <View style={styles.listHeader}>
            <Text style={styles.cardTitle}>{view}</Text>
            <Text style={styles.countBadge}>{filtered.length}</Text>
          </View>
          {filtered.length === 0 ? (
            <Text style={styles.emptyText}>
              Nothing here yet. Approve billers in Settings → Gmail & Senders to track them
              automatically.
            </Text>
          ) : (
            filtered.map((ob, idx) => (
              <ObligationRow
                key={ob.id}
                obligation={ob}
                isFirst={idx === 0}
                onPrimaryAction={handlePrimary}
                primaryLabel={ob.type === 'renewal' ? 'Mark Handled' : 'Mark Paid'}
              />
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
  eyebrow: { fontSize: 13, fontWeight: '600', color: Palette.inkMuted, marginBottom: 2 },
  heading: { fontSize: 32, fontWeight: '700', color: Palette.ink, letterSpacing: -0.8 },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: Palette.inkMuted,
  },
  heroBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: Radii.pill,
  },
  heroBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  heroAmount: {
    fontSize: 38,
    fontWeight: '700',
    color: Palette.ink,
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
    marginVertical: 6,
  },
  heroSub: { fontSize: 13, color: Palette.inkMuted, lineHeight: 19 },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: Palette.ink, letterSpacing: -0.25 },
  countBadge: { fontSize: 13, fontWeight: '700', color: Palette.inkMuted, fontVariant: ['tabular-nums'] },
  emptyText: { fontSize: 14, color: Palette.inkMuted, lineHeight: 21 },
});
