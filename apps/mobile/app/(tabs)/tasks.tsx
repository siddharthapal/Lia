import { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';

const TASK_FILTERS = ['All', 'My Tasks', 'Shared', 'Overdue', 'Completed'] as const;

export default function TasksScreen() {
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<(typeof TASK_FILTERS)[number]>('All');

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 14, paddingBottom: 110 },
        ]}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.kicker}>HOUSEHOLD OBLIGATIONS</Text>
        <Text style={styles.heading}>Tasks</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {TASK_FILTERS.map((item) => (
            <GlassPill
              key={item}
              label={item}
              active={filter === item}
              dotColor={item === 'Overdue' ? '#DC2626' : undefined}
              onPress={() => setFilter(item)}
            />
          ))}
        </ScrollView>

        <GlassCard accentColor="#7C3AED">
          <Text style={styles.cardTitle}>{filter} Tasks</Text>
          <Text style={styles.emptyText}>
            You're all caught up. Actionable school forms, document uploads, and return deadlines from approved Gmail senders will appear here automatically.
          </Text>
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
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', paddingLeft: 6, marginBottom: 6 },
  emptyText: { fontSize: 14, color: '#475569', paddingLeft: 6, lineHeight: 20 },
});
