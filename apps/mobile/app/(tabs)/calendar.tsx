import { StyleSheet, Text, View } from 'react-native';

export default function CalendarScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Household Calendar</Text>
      <Text style={styles.body}>
        Monthly, Weekly, and Daily views for Scheduled Events and Obligation Deadline markers (Sprint 5).
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F8FAFC' },
  title: { fontSize: 20, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  body: { fontSize: 14, color: '#64748B', textAlign: 'center' },
});
