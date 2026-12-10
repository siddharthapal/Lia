import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SyncStatusBanner } from '@/components/SyncStatusBanner';
import {
  GlassBackground,
  GlassCard,
  LuminousCard,
  QuickAddButton,
} from '@/components/ui/Glass';
import { Fonts, Palette, Radii, Spacing } from '@/constants/theme';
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

  const next7DaysCount = useMemo(() => {
    const todayMs = new Date(todayIso).getTime();
    const limitMs = todayMs + 7 * 86_400_000;
    return (calendarQuery.data?.items ?? []).filter((it) => {
      if (!it.date) return false;
      const t = new Date(it.date).getTime();
      return t >= todayMs && t <= limitMs;
    }).length;
  }, [calendarQuery.data, todayIso]);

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
          <QuickAddButton onPress={() => router.push('/quick-add?type=event')} />
        </View>

        <SyncStatusBanner />

        <GlassCard>
          <View style={styles.monthHeader}>
            <Pressable
              onPress={() => shiftMonth(-1)}
              hitSlop={8}
              style={({ pressed }) => [styles.navBtn, pressed && { opacity: 0.7 }]}>
              <SymbolView
                name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }}
                tintColor={Palette.onBackground}
                size={16}
              />
            </Pressable>
            <Text style={styles.monthTitle}>
              {MONTH_NAMES[month]} {year}
            </Text>
            <Pressable
              onPress={() => shiftMonth(1)}
              hitSlop={8}
              style={({ pressed }) => [styles.navBtn, pressed && { opacity: 0.7 }]}>
              <SymbolView
                name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                tintColor={Palette.onBackground}
                size={16}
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
              const hasDeadline = dayItems.some((i) => i.kind === 'deadline' || i.kind === 'projected');

              let tintStyle = null;
              let dotColor: string | null = null;
              if (hasOverdue) {
                tintStyle = styles.dayTintOverdue;
                dotColor = Palette.errorContainer;
              } else if (hasDeadline) {
                tintStyle = styles.dayTintBill;
                dotColor = Palette.meshSand;
              } else if (hasEvent) {
                tintStyle = styles.dayTintEvent;
                dotColor = Palette.secondaryContainer;
              }

              return (
                <Pressable key={iso} style={styles.dayCell} onPress={() => setSelectedIso(iso)}>
                  <View
                    style={[
                      styles.dayBubble,
                      tintStyle,
                      isToday && !isSelected && styles.dayBubbleToday,
                      isSelected && styles.dayBubbleSelected,
                    ]}>
                    <Text
                      style={[
                        styles.dayText,
                        hasOverdue && !isSelected && { color: Palette.errorContainer },
                        isSelected && styles.dayTextSelected,
                      ]}>
                      {day}
                    </Text>
                    {dotColor ? <View style={[styles.dot, { backgroundColor: dotColor }]} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: Palette.secondaryContainer }]} />
              <Text style={styles.legendText}>Event</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: Palette.meshSand }]} />
              <Text style={styles.legendText}>Bill / Due</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: Palette.errorContainer }]} />
              <Text style={styles.legendText}>Overdue</Text>
            </View>
          </View>
        </GlassCard>

        {/* Selected Day & Next 7 Days Glass Card */}
        <GlassCard>
          <View style={styles.agendaHeader}>
            <Text style={styles.cardTitle}>{formatAgendaHeading(selectedIso)}</Text>
            <View style={styles.iceCountPill}>
              <Text style={styles.iceCountText}>
                Next 7d · {next7DaysCount} item{next7DaysCount === 1 ? '' : 's'}
              </Text>
            </View>
          </View>

          {selectedItems.length === 0 ? (
            <LuminousCard tone="ice" style={{ opacity: 0.85 }}>
              <Text style={styles.agendaTitle}>No items scheduled</Text>
              <Text style={styles.agendaMeta}>Tap + above to add a bill, task, or event</Text>
            </LuminousCard>
          ) : (
            <View style={{ gap: 8 }}>
              {selectedItems.map((it, idx) => (
                <Pressable
                  key={`${it.id}-${it.date}-${idx}`}
                  onPress={() => router.push(`/obligation/${it.id}`)}
                  style={({ pressed }) => pressed && { opacity: 0.82 }}>
                  <LuminousCard tone={it.is_overdue ? 'error' : 'ice'} style={styles.agendaRow}>
                    <View
                      style={[
                        styles.agendaIconBadge,
                        { backgroundColor: it.is_overdue ? Palette.error : Palette.secondary },
                      ]}>
                      <SymbolView
                        name={{
                          ios: it.kind === 'event' ? 'calendar' : 'creditcard.fill',
                          android: it.kind === 'event' ? 'event' : 'receipt_long',
                          web: it.kind === 'event' ? 'event' : 'receipt_long',
                        }}
                        tintColor={Palette.onSecondary}
                        size={14}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.agendaTitle} numberOfLines={1}>
                        {it.title}
                      </Text>
                      <Text
                        style={[
                          styles.agendaMeta,
                          it.is_overdue && { color: Palette.error },
                        ]}>
                        {it.is_projected ? 'Projected recurring' : `${it.type} · ${it.status}`}
                        {it.amount !== null
                          ? ` · ${formatMoney(it.amount, it.currency ?? 'CAD')}`
                          : ''}
                      </Text>
                    </View>
                    <SymbolView
                      name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                      tintColor={it.is_overdue ? Palette.error : Palette.secondary}
                      size={13}
                    />
                  </LuminousCard>
                </Pressable>
              ))}
            </View>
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
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  monthTitle: { fontFamily: Fonts.title, fontSize: 17, color: Palette.onBackground },
  navBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekRow: { flexDirection: 'row', marginBottom: 8 },
  weekLabel: {
    width: '14.28%',
    textAlign: 'center',
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.secondaryContainer,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: {
    width: '14.28%',
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBubble: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dayTintEvent: {
    backgroundColor: 'rgba(29, 78, 216, 0.30)',
  },
  dayTintBill: {
    backgroundColor: 'rgba(251, 146, 60, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(251, 146, 60, 0.45)',
  },
  dayTintOverdue: {
    backgroundColor: 'rgba(159, 18, 57, 0.38)',
    borderWidth: 1,
    borderColor: 'rgba(255, 228, 230, 0.50)',
  },
  dayBubbleToday: {
    borderWidth: 1.5,
    borderColor: Palette.surfaceLowest,
  },
  dayBubbleSelected: {
    backgroundColor: Palette.secondary,
    borderWidth: 1.5,
    borderColor: Palette.surfaceLowest,
  },
  dayText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 14,
    color: Palette.onBackground,
    fontVariant: ['tabular-nums'],
  },
  dayTextSelected: { color: Palette.onSecondary },
  dot: { width: 5, height: 5, borderRadius: 3 },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 18,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.glassBorderSubtle,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  legendText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.secondaryContainer,
  },
  agendaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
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
  agendaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  agendaIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  agendaTitle: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 15,
    color: Palette.onSurface,
  },
  agendaMeta: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Palette.onSecondaryContainer,
    marginTop: 2,
    textTransform: 'capitalize',
  },
});
