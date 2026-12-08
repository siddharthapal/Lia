import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';
import { fetchCalendarItems, formatMoney, type CalendarItem } from '@/lib/obligations';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad(n: number) {
  return String(n).padStart(2, '0');
}
function isoDate(y: number, m: number, d: number) {
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

export default function CalendarScreen() {
  const insets = useSafeAreaInsets();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const todayIso = isoDate(now.getFullYear(), now.getMonth(), now.getDate());
  const [selectedIso, setSelectedIso] = useState(todayIso);

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay();
  const start = isoDate(year, month, 1);
  const end = isoDate(year, month, daysInMonth);

  const calendarQuery = useQuery({
    queryKey: ['calendar', start, end],
    queryFn: () => fetchCalendarItems(start, end),
    retry: false,
  });

  const itemsByDate = useMemo(() => {
    const map: Record<string, CalendarItem[]> = {};
    for (const it of calendarQuery.data?.items ?? []) {
      if (!it.date) continue;
      (map[it.date] ||= []).push(it);
    }
    return map;
  }, [calendarQuery.data]);

  const selectedItems = itemsByDate[selectedIso] ?? [];

  function shiftMonth(delta: number) {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  }

  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14, paddingBottom: 110 }]}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.kicker}>CONSOLIDATED SCHEDULE</Text>
        <Text style={styles.heading}>Calendar</Text>

        <SyncStatusBanner />

        <GlassCard>
          <View style={styles.monthHeader}>
            <Pressable onPress={() => shiftMonth(-1)} hitSlop={12}>
              <Text style={styles.chevron}>‹</Text>
            </Pressable>
            <Text style={styles.monthTitle}>
              {MONTH_NAMES[month]} {year}
            </Text>
            <Pressable onPress={() => shiftMonth(1)} hitSlop={12}>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          </View>

          <View style={styles.legendRow}>
            <GlassPill label="Event" dotColor="#0284C7" />
            <GlassPill label="Bill/Due" dotColor="#D97706" />
            <GlassPill label="Est. Future" dotColor="#7C3AED" />
          </View>

          <View style={styles.weekRow}>
            {WEEKDAYS.map((day, idx) => (
              <Text key={`${day}-${idx}`} style={styles.weekLabel}>
                {day}
              </Text>
            ))}
          </View>

          <View style={styles.grid}>
            {cells.map((day, idx) => {
              if (day === null) return <View key={`e-${idx}`} style={styles.dayCell} />;
              const iso = isoDate(year, month, day);
              const dayItems = itemsByDate[iso] ?? [];
              const isSelected = iso === selectedIso;
              const isToday = iso === todayIso;
              const hasOverdue = dayItems.some((i) => i.is_overdue);
              const hasEvent = dayItems.some((i) => i.kind === 'event');
              const hasDeadline = dayItems.some((i) => i.kind === 'deadline');
              const hasProjected = dayItems.some((i) => i.kind === 'projected');
              return (
                <Pressable key={iso} style={styles.dayCell} onPress={() => setSelectedIso(iso)}>
                  <View
                    style={[
                      styles.dayBubble,
                      isToday && styles.dayBubbleToday,
                      isSelected && styles.dayBubbleSelected,
                    ]}>
                    <Text style={[styles.dayText, isSelected && styles.dayTextSelected]}>{day}</Text>
                  </View>
                  <View style={styles.dotRow}>
                    {hasEvent ? <View style={[styles.dot, { backgroundColor: '#0284C7' }]} /> : null}
                    {hasDeadline ? (
                      <View style={[styles.dot, { backgroundColor: hasOverdue ? '#DC2626' : '#D97706' }]} />
                    ) : null}
                    {hasProjected ? <View style={[styles.dot, { backgroundColor: '#7C3AED' }]} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </GlassCard>

        <GlassCard accentColor="#0284C7">
          <Text style={styles.cardTitle}>{selectedIso} — Agenda</Text>
          {selectedItems.length === 0 ? (
            <Text style={styles.emptyText}>No events or deadlines on this date.</Text>
          ) : (
            selectedItems.map((it, idx) => (
              <Pressable
                key={`${it.id}-${it.date}-${idx}`}
                style={styles.agendaRow}
                onPress={() => router.push(`/obligation/${it.id}`)}>
                <View
                  style={[
                    styles.agendaDot,
                    {
                      backgroundColor: it.is_overdue
                        ? '#DC2626'
                        : it.kind === 'projected'
                          ? '#7C3AED'
                          : it.kind === 'event'
                            ? '#0284C7'
                            : '#D97706',
                    },
                  ]}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.agendaTitle}>{it.title}</Text>
                  <Text style={styles.agendaMeta}>
                    {it.is_projected ? 'PROJECTED RECURRING' : `${it.type.toUpperCase()} • ${it.status}`}
                    {it.amount !== null ? ` • ${formatMoney(it.amount, it.currency ?? 'CAD')}` : ''}
                  </Text>
                </View>
              </Pressable>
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
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: '#0284C7' },
  heading: { fontSize: 30, fontWeight: '800', color: '#0F172A', letterSpacing: -0.5 },
  monthHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  monthTitle: { fontSize: 17, fontWeight: '700', color: '#0F172A' },
  chevron: { fontSize: 28, fontWeight: '600', color: '#0284C7', paddingHorizontal: 10 },
  legendRow: { flexDirection: 'row', gap: 6, marginBottom: 12, flexWrap: 'wrap' },
  weekRow: { flexDirection: 'row', marginBottom: 6 },
  weekLabel: { width: '14.28%', textAlign: 'center', fontSize: 12, fontWeight: '700', color: '#64748B' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: { width: '14.28%', height: 46, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 2 },
  dayBubble: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dayBubbleToday: { borderWidth: 1.5, borderColor: '#0284C7' },
  dayBubbleSelected: { backgroundColor: '#0284C7' },
  dayText: { fontSize: 14, fontWeight: '600', color: '#1E293B' },
  dayTextSelected: { color: '#FFFFFF' },
  dotRow: { flexDirection: 'row', gap: 3, marginTop: 3, height: 6 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', paddingLeft: 6, marginBottom: 6 },
  emptyText: { fontSize: 14, color: '#475569', paddingLeft: 6, lineHeight: 20 },
  agendaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingLeft: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.22)',
  },
  agendaDot: { width: 10, height: 10, borderRadius: 5 },
  agendaTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  agendaMeta: { fontSize: 12, color: '#64748B', marginTop: 2 },
});
