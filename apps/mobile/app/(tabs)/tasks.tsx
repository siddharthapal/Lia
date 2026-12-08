import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ObligationRow } from '@/components/ObligationRow';
import { GlassBackground, GlassCard, GlassSegment } from '@/components/ui/Glass';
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
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14, paddingBottom: 110 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={tasksQuery.isRefetching}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['obligations'] })}
          />
        }>
        <Text style={styles.kicker}>HOUSEHOLD OBLIGATIONS</Text>
        <Text style={styles.heading}>Tasks</Text>

        <GlassSegment
          options={TASK_FILTERS}
          value={filter}
          onChange={setFilter}
          badges={overdueCount > 0 ? { Overdue: overdueCount } : undefined}
        />

        <GlassCard accentColor="#7C3AED">
          <Text style={styles.cardTitle}>
            {filter} Tasks ({filtered.length})
          </Text>
          {filtered.length === 0 ? (
            <Text style={styles.emptyText}>
              You're all caught up. Actionable school forms, document uploads, and return deadlines
              from approved Gmail senders will appear here automatically.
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
  content: { paddingHorizontal: 18, gap: 14 },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: '#7C3AED' },
  heading: { fontSize: 30, fontWeight: '800', color: '#0F172A', letterSpacing: -0.5 },
  filterRow: { flexDirection: 'row', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', paddingLeft: 6, marginBottom: 4 },
  emptyText: { fontSize: 14, color: '#475569', paddingLeft: 6, lineHeight: 20 },
});
