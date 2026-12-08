import { StyleSheet, Text, View } from 'react-native';

export default function BillsScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Bills & Renewals</Text>
      <Text style={styles.body}>
        Track upcoming CAD payment deadlines and recurring renewals from approved emails — no bank login required.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F8FAFC' },
  title: { fontSize: 20, fontWeight: '700', color: '#0F172A', marginBottom: 8 },
  body: { fontSize: 14, color: '#64748B', textAlign: 'center' },
});
