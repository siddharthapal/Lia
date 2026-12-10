import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ObligationRow } from '@/components/ObligationRow';
import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import {
  GlassBackground,
  GlassCard,
  GlassSegment,
  QuickAddButton,
} from '@/components/ui/Glass';
import { Fonts, Palette, Radii, Spacing } from '@/constants/theme';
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
  const isOverdueTab = view === 'Overdue';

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
            refreshing={refreshing}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['obligations'] })}
          />
        }>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.eyebrow}>Payments & Renewals</Text>
            <Text style={styles.heading}>Bills</Text>
          </View>
          <QuickAddButton onPress={() => router.push('/quick-add?type=bill')} />
        </View>

        <SyncStatusBanner />

        {/* Due This Month Hero Glass Card */}
        <GlassCard>
          <View style={styles.heroTopRow}>
            <Text style={styles.heroLabel}>DUE THIS MONTH · CAD</Text>
            <View style={overdueCount > 0 ? styles.errorCountPill : styles.iceCountPill}>
              <Text style={overdueCount > 0 ? styles.errorCountText : styles.iceCountText}>
                {overdueCount > 0 ? `${overdueCount} overdue` : 'On track'}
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
          <View style={styles.sectionHeaderBetween}>
            <View style={styles.sectionHeader}>
              <LinearGradient
                colors={
                  isOverdueTab
                    ? [Palette.meshSand, Palette.error]
                    : [Palette.meshSand, Palette.secondary]
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.iconBadge}>
                <SymbolView
                  name={{ ios: 'doc.text.fill', android: 'receipt_long', web: 'receipt_long' }}
                  tintColor={Palette.onSecondary}
                  size={16}
                />
              </LinearGradient>
              <Text style={styles.cardTitle}>{view}</Text>
            </View>
            <View style={isOverdueTab ? styles.errorCountPill : styles.iceCountPill}>
              <Text style={isOverdueTab ? styles.errorCountText : styles.iceCountText}>
                {filtered.length} {isOverdueTab ? 'overdue' : view === 'Paid' ? 'paid' : 'due'}
              </Text>
            </View>
          </View>

          {filtered.length === 0 ? (
            <Text style={styles.emptyText}>
              Nothing here yet. Approve billers in Settings → Gmail & Senders to track them
              automatically.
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
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.lg },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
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
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroLabel: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    letterSpacing: 0.5,
    color: Palette.secondaryContainer,
  },
  heroAmount: {
    fontFamily: Fonts.display,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -0.4,
    color: Palette.onBackground,
    fontVariant: ['tabular-nums'],
    marginVertical: 6,
  },
  heroSub: {
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.secondaryContainer,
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
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontFamily: Fonts.title, fontSize: 17, color: Palette.onBackground },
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
  emptyText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Palette.secondaryContainer,
    lineHeight: 20,
  },
});
