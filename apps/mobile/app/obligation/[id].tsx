import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';
import {
  fetchObligationDetail,
  formatDueLabel,
  formatMoney,
  shareObligation,
  unshareObligation,
  updateObligationStatus,
  type ObligationStatus,
} from '@/lib/obligations';

export default function ObligationDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['obligation', id],
    queryFn: () => fetchObligationDetail(String(id)),
    enabled: !!id,
  });
  const ob = detailQuery.data;

  async function changeStatus(status: ObligationStatus) {
    if (!ob) return;
    try {
      await updateObligationStatus(ob.id, status);
      queryClient.invalidateQueries({ queryKey: ['obligations'] });
      queryClient.invalidateQueries({ queryKey: ['obligation', id] });
      queryClient.invalidateQueries({ queryKey: ['calendar'] });
      if (status !== 'pending') router.back();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not update');
    }
  }

  async function toggleShare() {
    if (!ob) return;
    try {
      if (ob.visibility === 'shared') {
        await unshareObligation(ob.id);
      } else {
        await shareObligation(ob.id);
      }
      queryClient.invalidateQueries({ queryKey: ['obligation', id] });
      queryClient.invalidateQueries({ queryKey: ['obligations'] });
      queryClient.invalidateQueries({ queryKey: ['calendar'] });
    } catch (err) {
      Alert.alert('Sharing', err instanceof Error ? err.message : 'Could not update sharing');
    }
  }

  const isDone = ob ? ['completed', 'paid', 'handled'].includes(ob.status) : false;
  const doneStatus: ObligationStatus = ob?.type === 'bill' ? 'paid' : ob?.type === 'renewal' ? 'handled' : 'completed';

  return (
    <GlassBackground>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14, paddingBottom: 48 }]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <GlassPill label="← Back" onPress={() => router.back()} />
        </View>

        {!ob ? (
          <Text style={styles.muted}>Loading...</Text>
        ) : (
          <>
            <Text style={styles.kicker}>{ob.type.toUpperCase()} • {ob.category}</Text>
            <Text style={styles.heading}>{ob.title}</Text>

            <GlassCard accentColor={ob.is_overdue ? '#DC2626' : '#0284C7'}>
              <Row label="Status" value={ob.status.replace('_', ' ').toUpperCase()} />
              <Row label="Due" value={formatDueLabel(ob)} danger={ob.is_overdue} />
              {ob.amount !== null ? <Row label="Amount" value={formatMoney(ob.amount, ob.currency)} /> : null}
              {ob.provider_name ? <Row label="Provider" value={ob.provider_name} /> : null}
              {ob.start_at ? <Row label="Starts" value={new Date(ob.start_at).toLocaleString('en-CA')} /> : null}
              <Row label="Priority" value={ob.priority} />
              <Row label="Visibility" value={(ob.visibility ?? 'private').toUpperCase()} />
              <Row label="Created by" value={ob.created_via === 'ai' ? 'LifeAdmin AI' : 'You'} />
              {ob.description ? <Text style={styles.desc}>{ob.description}</Text> : null}
            </GlassCard>

            <GlassCard>
              <Text style={styles.cardTitle}>Actions</Text>
              <View style={styles.actionRow}>
                {!isDone ? (
                  <GlassPill
                    label={ob.type === 'bill' ? 'Mark Paid' : ob.type === 'renewal' ? 'Mark Handled' : 'Mark Complete'}
                    dotColor="#059669"
                    onPress={() => changeStatus(doneStatus)}
                  />
                ) : (
                  <GlassPill label="Undo (Mark Pending)" onPress={() => changeStatus('pending')} />
                )}
                <GlassPill
                  label={ob.visibility === 'shared' ? 'Make Private' : 'Share with Household'}
                  dotColor="#7C3AED"
                  onPress={toggleShare}
                />
                {!isDone ? <GlassPill label="Dismiss" dotColor="#64748B" onPress={() => changeStatus('dismissed')} /> : null}
                {!isDone ? <GlassPill label="Cancel" dotColor="#DC2626" onPress={() => changeStatus('cancelled')} /> : null}
              </View>
            </GlassCard>

            <GlassCard accentColor="#7C3AED">
              <Text style={styles.cardTitle}>Source Emails</Text>
              {(ob.sources ?? []).length === 0 ? (
                <Text style={styles.muted}>Created manually — no source email.</Text>
              ) : (
                ob.sources!.map((s, i) => (
                  <Pressable
                    key={i}
                    style={styles.sourceRow}
                    onPress={() => s.email_messages?.gmail_permalink && Linking.openURL(s.email_messages.gmail_permalink)}>
                    <Text style={styles.sourceSubject}>{s.email_messages?.subject || '(No subject)'}</Text>
                    <Text style={styles.sourceMeta}>
                      {s.email_messages?.from_name || s.email_messages?.from_address} • {s.relationship.replace('_', ' ')}
                    </Text>
                    <Text style={styles.sourceLink}>Open original email in Gmail ↗</Text>
                  </Pressable>
                ))
              )}
            </GlassCard>
          </>
        )}
      </ScrollView>
    </GlassBackground>
  );
}

function Row({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, danger && { color: '#DC2626' }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 18, gap: 14 },
  topBar: { flexDirection: 'row' },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.1, color: '#0284C7' },
  heading: { fontSize: 24, fontWeight: '800', color: '#0F172A', letterSpacing: -0.4 },
  muted: { fontSize: 14, color: '#64748B', paddingLeft: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7, paddingLeft: 6, gap: 12 },
  rowLabel: { fontSize: 13, color: '#64748B', fontWeight: '600' },
  rowValue: { fontSize: 14, color: '#0F172A', fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  desc: { fontSize: 13, color: '#475569', lineHeight: 19, paddingLeft: 6, marginTop: 6 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A', paddingLeft: 6, marginBottom: 8 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingLeft: 6 },
  sourceRow: { paddingVertical: 8, paddingLeft: 6, gap: 2 },
  sourceSubject: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  sourceMeta: { fontSize: 12, color: '#64748B' },
  sourceLink: { fontSize: 12, color: '#0284C7', fontWeight: '700', marginTop: 2 },
});
