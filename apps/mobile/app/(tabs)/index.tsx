import { useQuery } from '@tanstack/react-query';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { getApiHealth } from '@/lib/api';

const DASHBOARD_SECTIONS = [
  { title: 'Upcoming Events', empty: 'No upcoming events.' },
  { title: 'Tasks & Actions', empty: "You're all caught up on tasks." },
  { title: 'Upcoming Deadlines', empty: 'No upcoming deadlines.' },
  { title: 'Bills & Renewals', empty: 'No upcoming bills or renewals.' },
  { title: 'Needs Review', empty: 'No items need review.' },
  { title: 'Recently Discovered', empty: 'Connect Gmail in Sprint 2 to start discovering responsibilities.' },
];

export default function HomeScreen() {
  const healthQuery = useQuery({
    queryKey: ['api-health'],
    queryFn: getApiHealth,
  });

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>LifeAdmin Command Center</Text>
      <Text style={styles.subtitle}>
        API Status:{' '}
        {healthQuery.isLoading
          ? 'Checking...'
          : healthQuery.isError
            ? 'Offline (start FastAPI on :8000)'
            : `${healthQuery.data?.status.toUpperCase()} (${healthQuery.data?.env})`}
      </Text>

      {DASHBOARD_SECTIONS.map((section) => (
        <View key={section.title} style={styles.card}>
          <Text style={styles.cardTitle}>{section.title}</Text>
          <Text style={styles.emptyText}>{section.empty}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 16, gap: 12 },
  heading: { fontSize: 22, fontWeight: '700', color: '#0F172A' },
  subtitle: { fontSize: 13, color: '#475569', marginBottom: 8 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cardTitle: { fontSize: 16, fontWeight: '600', color: '#0F172A', marginBottom: 6 },
  emptyText: { fontSize: 14, color: '#64748B' },
});
