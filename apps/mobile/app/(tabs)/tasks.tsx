import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ObligationRow } from '@/components/ObligationRow';
import { GlassBackground, GlassCard, GlassSegment } from '@/components/ui/Glass';
import { Palette, Spacing } from '@/constants/theme';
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
            refreshing={tasksQuery.isRefetching}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['obligations'] })}
          />
        }>
        <View>
          <Text style={styles.eyebrow}>Action Items</Text>
          <Text style={styles.heading}>Tasks</Text>
        </View>

        <GlassSegment
          options={TASK_FILTERS}
          value={filter}
          onChange={setFilter}
          badges={overdueCount > 0 ? { Overdue: overdueCount } : undefined}
        />

        <GlassCard>
          <View style={styles.sectionHeader}>
            <View style={[styles.iconBadge, { backgroundColor: Palette.plumSoft }]}>
              <SymbolView
                name={{ ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' }}
                tintColor={Palette.plum}
                size={13}
              />
            </View>
            <Text style={styles.cardTitle}>{filter}</Text>
            <Text style={styles.countBadge}>{filtered.length}</Text>
          </View>
          {filtered.length === 0 ? (
            <Text style={styles.emptyText}>
              You're all caught up. Actionable school forms, document uploads, and return deadlines
              from approved Gmail senders appear here automatically.
            </Text>
          ) : (
            filtered.map((ob, idx) => (
              <ObligationRow
                key={ob.id}
                obligation={ob}
                isFirst={idx === 0}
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
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.sectionGap },
  eyebrow: { fontSize: 13, fontWeight: '600', color: Palette.inkMuted, marginBottom: 2 },
  heading: { fontSize: 32, fontWeight: '700', color: Palette.ink, letterSpacing: -0.8 },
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
  cardTitle: { fontSize: 16, fontWeight: '700', color: Palette.ink, letterSpacing: -0.25 },
  countBadge: { fontSize: 13, fontWeight: '700', color: Palette.inkMuted, fontVariant: ['tabular-nums'] },
  emptyText: { fontSize: 14, color: Palette.inkMuted, lineHeight: 21 },
});
