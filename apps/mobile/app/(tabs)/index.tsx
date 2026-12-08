import { useQuery } from '@tanstack/react-query';
import { SymbolView } from 'expo-symbols';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';
import { getApiHealth } from '@/lib/api';
import { useUIStore } from '@/store/uiStore';

const DASHBOARD_SECTIONS = [
  {
    title: 'Upcoming Events',
    empty: 'No upcoming appointments, school trips, or bookings.',
    icon: 'calendar.badge.clock' as const,
    accent: '#0284C7',
  },
  {
    title: 'Tasks & Actions',
    empty: "You're all caught up on household tasks.",
    icon: 'checklist' as const,
    accent: '#7C3AED',
  },
  {
    title: 'Upcoming Deadlines',
    empty: 'No approaching form or obligation deadlines.',
    icon: 'clock.badge.exclamationmark' as const,
    accent: '#D97706',
  },
  {
    title: 'Bills & Renewals',
    empty: 'No unpaid bills or upcoming renewals.',
    icon: 'dollarsign.circle' as const,
    accent: '#059669',
  },
  {
    title: 'Needs Review',
    empty: 'No AI extractions waiting for your confirmation.',
    icon: 'sparkles' as const,
    accent: '#DB2777',
  },
  {
    title: 'Recently Discovered',
    empty: 'Connect Gmail in Sprint 2 to start discovering responsibilities.',
    icon: 'envelope.badge' as const,
    accent: '#2563EB',
  },
];

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { selectedMemberId, setSelectedMemberId } = useUIStore();
  const healthQuery = useQuery({
    queryKey: ['api-health'],
    queryFn: getApiHealth,
  });

  const isOnline = healthQuery.data?.status === 'ok';

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 14, paddingBottom: 110 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.kicker}>HOUSEHOLD COMMAND CENTER</Text>
            <Text style={styles.heading}>LifeAdmin</Text>
          </View>
          <GlassPill
            label={
              healthQuery.isLoading
                ? 'Connecting...'
                : isOnline
                  ? 'API Live'
                  : 'API Offline'
            }
            dotColor={healthQuery.isLoading ? '#D97706' : isOnline ? '#059669' : '#DC2626'}
          />
        </View>

        <View style={styles.filterRow}>
          <GlassPill
            label="All Household"
            active={selectedMemberId === null}
            onPress={() => setSelectedMemberId(null)}
          />
          <GlassPill
            label="My Items"
            active={selectedMemberId === 'me'}
            onPress={() => setSelectedMemberId('me')}
          />
          <GlassPill
            label="Shared"
            active={selectedMemberId === 'shared'}
            onPress={() => setSelectedMemberId('shared')}
          />
        </View>

        <GlassCard style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <View style={styles.statBox}>
              <Text style={styles.statValue}>0</Text>
              <Text style={styles.statLabel}>Due This Week</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.statBox}>
              <Text style={styles.statValue}>0</Text>
              <Text style={styles.statLabel}>Needs Review</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.statBox}>
              <Text style={[styles.statValue, { color: '#059669' }]}>$0</Text>
              <Text style={styles.statLabel}>Bills (CAD)</Text>
            </View>
          </View>
        </GlassCard>

        {DASHBOARD_SECTIONS.map((section) => (
          <GlassCard key={section.title} accentColor={section.accent}>
            <View style={styles.sectionHeader}>
              <View style={[styles.iconBadge, { backgroundColor: `${section.accent}18` }]}>
                <SymbolView
                  name={{ ios: section.icon, android: 'circle', web: 'circle' }}
                  tintColor={section.accent}
                  size={18}
                />
              </View>
              <Text style={styles.cardTitle}>{section.title}</Text>
            </View>
            <Text style={styles.emptyText}>{section.empty}</Text>
          </GlassCard>
        ))}
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 14 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  kicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: '#0284C7',
    marginBottom: 2,
  },
  heading: {
    fontSize: 30,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.5,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  summaryCard: {
    marginTop: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  divider: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(148, 163, 184, 0.30)',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
    paddingLeft: 6,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#475569',
    paddingLeft: 6,
  },
});
