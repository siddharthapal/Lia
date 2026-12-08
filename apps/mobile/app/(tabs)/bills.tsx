import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ObligationRow } from '@/components/ObligationRow';
import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import { GlassBackground, GlassCard, GlassSegment } from '@/components/ui/Glass';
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
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14, paddingBottom: 110 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['obligations'] })}
          />
        }>
        <Text style={styles.kicker}>PAYMENTS & RENEWALS</Text>
        <Text style={styles.heading}>Bills & Renewals</Text>

        <SyncStatusBanner />

        <GlassCard accentColor={overdueCount > 0 ? '#DC2626' : '#059669'}>
          <Text style={styles.heroLabel}>DUE THIS MONTH (CAD)</Text>
          <Text style={styles.heroAmount}>{formatMoney(summary?.due_this_month_cad ?? 0)}</Text>
          <Text style={styles.heroSub}>
            {overdueCount > 0
              ? `${overdueCount} overdue bill${overdueCount === 1 ? '' : 's'} need attention`
              : 'Tracked from approved email notices — no bank credentials required.'}
          </Text>
        </GlassCard>

        <GlassSegment
          options={BILL_VIEWS}
          value={view}
          onChange={setView}
          badges={overdueCount > 0 ? { Overdue: overdueCount } : undefined}
        />

        <GlassCard>
          <Text style={styles.cardTitle}>
            {view} ({filtered.length})
          </Text>
          {filtered.length === 0 ? (
            <Text style={styles.emptyText}>
              Nothing here. Approve billers in Settings → Gmail & Senders, then tap Scan Approved Emails.
            </Text>
          ) : (
            filtered.map((ob) => (
              <ObligationRow
                key={ob.id}
                obligation={ob}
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
  content: { paddingHorizontal: 18, gap: 14 },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: '#059669' },
  heading: { fontSize: 30, fontWeight: '800', color: '#0F172A', letterSpacing: -0.5 },
  heroLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 1, color: '#64748B', paddingLeft: 6 },
  heroAmount: { fontSize: 34, fontWeight: '800', color: '#059669', paddingLeft: 6, marginVertical: 4 },
  heroSub: { fontSize: 13, color: '#475569', paddingLeft: 6, lineHeight: 18 },
  filterRow: { flexDirection: 'row', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', marginBottom: 4, paddingLeft: 6 },
  emptyText: { fontSize: 14, color: '#475569', lineHeight: 20, paddingLeft: 6 },
});
