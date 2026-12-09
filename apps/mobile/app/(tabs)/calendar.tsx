import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';
import { Palette, Radii, Spacing } from '@/constants/theme';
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
function formatAgendaHeading(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-CA', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export default function CalendarScreen() {
  const insets = useSafeAreaInsets();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const todayIso = isoDate(now.getFullYear(), now.getMonth(), now.getDate());
  const [selectedIso, setSelectedIso] = useState(todayIso);

  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth();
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

  function jumpToToday() {
    setYear(now.getFullYear());
    setMonth(now.getMonth());
    setSelectedIso(todayIso);
  }

  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16, paddingBottom: 112 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.eyebrow}>Schedule</Text>
            <Text style={styles.heading}>Calendar</Text>
          </View>
          {!isCurrentMonth || selectedIso !== todayIso ? (
            <GlassPill label="Today" onPress={jumpToToday} />
          ) : null}
        </View>

        <SyncStatusBanner />

        <GlassCard>
          <View style={styles.monthHeader}>
            <Pressable
              onPress={() => shiftMonth(-1)}
              hitSlop={10}
              style={({ pressed }) => [styles.navBtn, pressed && { opacity: 0.6 }]}>
              <SymbolView
                name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }}
                tintColor={Palette.ink}
                size={14}
              />
            </Pressable>
            <Text style={styles.monthTitle}>
              {MONTH_NAMES[month]} {year}
            </Text>
            <Pressable
              onPress={() => shiftMonth(1)}
              hitSlop={10}
              style={({ pressed }) => [styles.navBtn, pressed && { opacity: 0.6 }]}>
              <SymbolView
                name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                tintColor={Palette.ink}
                size={14}
              />
            </Pressable>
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
                      isToday && !isSelected && styles.dayBubbleToday,
                      isSelected && styles.dayBubbleSelected,
                    ]}>
                    <Text
                      style={[
                        styles.dayText,
                        isToday && !isSelected && styles.dayTextToday,
                        isSelected && styles.dayTextSelected,
                      ]}>
                      {day}
                    </Text>
                  </View>
                  <View style={styles.dotRow}>
                    {hasEvent ? <View style={[styles.dot, { backgroundColor: Palette.indigo }]} /> : null}
                    {hasDeadline ? (
                      <View
                        style={[
                          styles.dot,
                          { backgroundColor: hasOverdue ? Palette.crimson : Palette.ochre },
                        ]}
                      />
                    ) : null}
                    {hasProjected ? (
                      <View style={[styles.dot, { backgroundColor: Palette.plum }]} />
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: Palette.indigo }]} />
              <Text style={styles.legendText}>Event</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: Palette.ochre }]} />
              <Text style={styles.legendText}>Bill / Due</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: Palette.plum }]} />
              <Text style={styles.legendText}>Est. Future</Text>
            </View>
          </View>
        </GlassCard>

        <GlassCard>
          <View style={styles.agendaHeader}>
            <Text style={styles.cardTitle}>{formatAgendaHeading(selectedIso)}</Text>
            <Text style={styles.agendaCount}>
              {selectedItems.length === 0
                ? 'Clear'
                : `${selectedItems.length} item${selectedItems.length === 1 ? '' : 's'}`}
            </Text>
          </View>
          {selectedItems.length === 0 ? (
            <Text style={styles.emptyText}>No events or deadlines scheduled for this day.</Text>
          ) : (
            selectedItems.map((it, idx) => (
              <Pressable
                key={`${it.id}-${it.date}-${idx}`}
                style={({ pressed }) => [
                  styles.agendaRow,
                  idx === 0 && styles.agendaRowFirst,
                  pressed && { opacity: 0.65 },
                ]}
                onPress={() => router.push(`/obligation/${it.id}`)}>
                <View
                  style={[
                    styles.agendaDot,
                    {
                      backgroundColor: it.is_overdue
                        ? Palette.crimson
                        : it.kind === 'projected'
                          ? Palette.plum
                          : it.kind === 'event'
                            ? Palette.indigo
                            : Palette.ochre,
                    },
                  ]}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.agendaTitle} numberOfLines={1}>
                    {it.title}
                  </Text>
                  <Text style={styles.agendaMeta}>
                    {it.is_projected ? 'Projected recurring' : `${it.type} · ${it.status}`}
                  </Text>
                </View>
                {it.amount !== null ? (
                  <Text style={styles.agendaAmount}>
                    {formatMoney(it.amount, it.currency ?? 'CAD')}
                  </Text>
                ) : null}
                <SymbolView
                  name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                  tintColor={Palette.inkFaint}
                  size={12}
                />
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
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.sectionGap },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  eyebrow: { fontSize: 13, fontWeight: '600', color: Palette.inkMuted, marginBottom: 2 },
  heading: { fontSize: 32, fontWeight: '700', color: Palette.ink, letterSpacing: -0.8 },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  monthTitle: { fontSize: 17, fontWeight: '700', color: Palette.ink, letterSpacing: -0.3 },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Palette.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekRow: { flexDirection: 'row', marginBottom: 8 },
  weekLabel: {
    width: '14.28%',
    textAlign: 'center',
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.inkFaint,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: { width: '14.28%', height: 46, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 2 },
  dayBubble: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dayBubbleToday: { borderWidth: 1.5, borderColor: Palette.ink },
  dayBubbleSelected: { backgroundColor: Palette.primary },
  dayText: { fontSize: 14, fontWeight: '600', color: Palette.ink, fontVariant: ['tabular-nums'] },
  dayTextToday: { fontWeight: '700' },
  dayTextSelected: { color: Palette.inkInverse },
  dotRow: { flexDirection: 'row', gap: 3, marginTop: 3, height: 6 },
  dot: { width: 4.5, height: 4.5, borderRadius: 3 },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 6, height: 6, borderRadius: 3 },
  legendText: { fontSize: 11.5, fontWeight: '600', color: Palette.inkMuted },
  agendaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: Palette.ink, letterSpacing: -0.25 },
  agendaCount: { fontSize: 12.5, fontWeight: '600', color: Palette.inkMuted },
  emptyText: { fontSize: 14, color: Palette.inkMuted, lineHeight: 20 },
  agendaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
  },
  agendaRowFirst: { borderTopWidth: 0, paddingTop: 4 },
  agendaDot: { width: 8, height: 8, borderRadius: 4 },
  agendaTitle: { fontSize: 15, fontWeight: '600', color: Palette.ink, letterSpacing: -0.2 },
  agendaMeta: { fontSize: 12.5, color: Palette.inkMuted, textTransform: 'capitalize' },
  agendaAmount: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.ink,
    fontVariant: ['tabular-nums'],
  },
});
