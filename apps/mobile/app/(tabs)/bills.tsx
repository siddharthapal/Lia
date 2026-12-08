import { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';

const BILL_VIEWS = ['Upcoming', 'Overdue', 'Renewals', 'Paid'] as const;

export default function BillsScreen() {
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<(typeof BILL_VIEWS)[number]>('Upcoming');

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 14, paddingBottom: 110 },
        ]}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.kicker}>PAYMENTS & RENEWALS</Text>
        <Text style={styles.heading}>Bills & Renewals</Text>

        <GlassCard accentColor="#059669">
          <Text style={styles.heroLabel}>DUE THIS MONTH (CAD)</Text>
          <Text style={styles.heroAmount}>$0.00</Text>
          <Text style={styles.heroSub}>
            Tracked strictly from approved email notices — no bank credentials required.
          </Text>
        </GlassCard>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {BILL_VIEWS.map((item) => (
            <GlassPill
              key={item}
              label={item}
              active={view === item}
              dotColor={item === 'Overdue' ? '#DC2626' : undefined}
              onPress={() => setView(item)}
            />
          ))}
        </ScrollView>

        <GlassCard>
          <Text style={styles.cardTitle}>{view}</Text>
          <Text style={styles.emptyText}>
            No {view.toLowerCase()} bills or renewals yet. Hydro, internet, phone, and insurance notices will appear here once Gmail is connected in Sprint 2.
          </Text>
        </GlassCard>
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 14 },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: '#059669' },
  heading: { fontSize: 30, fontWeight: '800', color: '#0F172A', letterSpacing: -0.5 },
  heroLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 1, color: '#64748B', paddingLeft: 6 },
  heroAmount: { fontSize: 34, fontWeight: '800', color: '#059669', paddingLeft: 6, marginVertical: 4 },
  heroSub: { fontSize: 13, color: '#475569', paddingLeft: 6, lineHeight: 18 },
  filterRow: { flexDirection: 'row', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', marginBottom: 6 },
  emptyText: { fontSize: 14, color: '#475569', lineHeight: 20 },
});
