import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

export default function CalendarScreen() {
  const insets = useSafeAreaInsets();
  const [viewMode, setViewMode] = useState<'Month' | 'Week' | 'Day'>('Month');
  const [selectedDay, setSelectedDay] = useState(8);

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 14, paddingBottom: 110 },
        ]}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.kicker}>CONSOLIDATED SCHEDULE</Text>
        <Text style={styles.heading}>Calendar</Text>

        <View style={styles.segmentRow}>
          {(['Month', 'Week', 'Day'] as const).map((mode) => (
            <GlassPill
              key={mode}
              label={mode}
              active={viewMode === mode}
              onPress={() => setViewMode(mode)}
            />
          ))}
        </View>

        <GlassCard>
          <View style={styles.monthHeader}>
            <Text style={styles.monthTitle}>December 2026</Text>
            <View style={styles.legendRow}>
              <GlassPill label="Event" dotColor="#0284C7" />
              <GlassPill label="Deadline" dotColor="#D97706" />
            </View>
          </View>

          <View style={styles.weekRow}>
            {WEEKDAYS.map((day, idx) => (
              <Text key={`${day}-${idx}`} style={styles.weekLabel}>
                {day}
              </Text>
            ))}
          </View>

          <View style={styles.grid}>
            <View style={styles.dayCell} />
            <View style={styles.dayCell} />
            {DAYS.map((day) => {
              const isSelected = day === selectedDay;
              return (
                <View key={day} style={styles.dayCell}>
                  <Text
                    onPress={() => setSelectedDay(day)}
                    style={[styles.dayText, isSelected && styles.dayTextSelected]}>
                    {day}
                  </Text>
                </View>
              );
            })}
          </View>
        </GlassCard>

        <GlassCard accentColor="#0284C7">
          <Text style={styles.cardTitle}>Dec {selectedDay} — Agenda</Text>
          <Text style={styles.emptyText}>
            No scheduled events or obligation deadline markers for this date yet.
          </Text>
        </GlassCard>
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 14 },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: '#0284C7' },
  heading: { fontSize: 30, fontWeight: '800', color: '#0F172A', letterSpacing: -0.5 },
  segmentRow: { flexDirection: 'row', gap: 8 },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  monthTitle: { fontSize: 17, fontWeight: '700', color: '#0F172A' },
  legendRow: { flexDirection: 'row', gap: 6 },
  weekRow: { flexDirection: 'row', marginBottom: 8 },
  weekLabel: {
    width: '14.28%',
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: {
    width: '14.28%',
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: {
    width: 30,
    height: 30,
    lineHeight: 30,
    textAlign: 'center',
    borderRadius: 15,
    fontSize: 14,
    fontWeight: '600',
    color: '#1E293B',
    overflow: 'hidden',
  },
  dayTextSelected: {
    backgroundColor: '#0284C7',
    color: '#FFFFFF',
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', paddingLeft: 6, marginBottom: 6 },
  emptyText: { fontSize: 14, color: '#475569', paddingLeft: 6, lineHeight: 20 },
});
