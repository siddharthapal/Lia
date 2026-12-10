import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ObligationRow } from '@/components/ObligationRow';
import {
  GlassBackground,
  GlassCard,
  GlassSegment,
  QuickAddButton,
} from '@/components/ui/Glass';
import { Fonts, Palette, Radii, Spacing } from '@/constants/theme';
import { fetchObligations, updateObligationStatus, type Obligation } from '@/lib/obligations';

const TASK_FILTERS = ['Upcoming', 'Overdue', 'Completed', 'All'] as const;
type TaskFilter = (typeof TASK_FILTERS)[number];

export default function TasksScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<TaskFilter>('Upcoming');

  const tasksQuery = useQuery({
    queryKey: ['obligations', 'task'],
    queryFn: () => fetchObligations({ type: 'task' }),
    retry: false,
  });

  const tasks = tasksQuery.data?.obligations ?? [];
  const overdueCount = tasks.filter((t) => t.is_overdue).length;

  const filtered: Obligation[] =
    filter === 'Upcoming'
      ? tasks.filter((t) => ['pending', 'in_progress'].includes(t.status) && !t.is_overdue)
      : filter === 'Overdue'
        ? tasks.filter((t) => t.is_overdue)
        : filter === 'Completed'
          ? tasks.filter((t) => ['completed', 'handled'].includes(t.status))
          : tasks;

  async function handleComplete(ob: Obligation) {
    try {
      await updateObligationStatus(ob.id, 'completed');
      queryClient.invalidateQueries({ queryKey: ['obligations'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not update');
    }
  }

  const isOverdueTab = filter === 'Overdue';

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
            refreshing={tasksQuery.isRefetching}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['obligations'] })}
          />
        }>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.eyebrow}>Action Items</Text>
            <Text style={styles.heading}>Tasks</Text>
          </View>
          <QuickAddButton onPress={() => router.push('/quick-add?type=task')} />
        </View>

        <GlassSegment
          options={TASK_FILTERS}
          value={filter}
          onChange={setFilter}
          badges={overdueCount > 0 ? { Overdue: overdueCount } : undefined}
        />

        <GlassCard>
          <View style={styles.sectionHeaderBetween}>
            <View style={styles.sectionHeader}>
              {isOverdueTab ? (
                <LinearGradient
                  colors={[Palette.meshSand, Palette.error]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.iconBadge}>
                  <SymbolView
                    name={{ ios: 'bolt.fill', android: 'bolt', web: 'bolt' }}
                    tintColor={Palette.onError}
                    size={16}
                  />
                </LinearGradient>
              ) : (
                <View style={styles.iconBadge}>
                  <SymbolView
                    name={{
                      ios: 'checkmark.circle.fill',
                      android: 'task_alt',
                      web: 'task_alt',
                    }}
                    tintColor={Palette.onSecondary}
                    size={16}
                  />
                </View>
              )}
              <Text style={styles.cardTitle}>{filter}</Text>
            </View>
            <View style={isOverdueTab ? styles.errorCountPill : styles.iceCountPill}>
              <Text style={isOverdueTab ? styles.errorCountText : styles.iceCountText}>
                {filtered.length} {isOverdueTab ? 'overdue' : filter === 'Completed' ? 'done' : 'tasks'}
              </Text>
            </View>
          </View>

          {filtered.length === 0 ? (
            <Text style={styles.emptyText}>
              You're all caught up. Actionable school forms, document uploads, and return deadlines
              from approved Gmail senders appear here automatically.
            </Text>
          ) : (
            filtered.map((ob) => (
              <ObligationRow
                key={ob.id}
                obligation={ob}
                onPrimaryAction={handleComplete}
                primaryLabel="Mark Complete"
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
    backgroundColor: Palette.secondary,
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
