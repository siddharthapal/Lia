import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BackButton,
  GlassBackground,
  GlassCard,
  GlassPill,
  PrimaryButton,
} from '@/components/ui/Glass';
import { Palette, Radii, Spacing } from '@/constants/theme';
import {
  fetchObligationDetail,
  formatDueLabel,
  formatMoney,
  shareObligation,
  unshareObligation,
  updateObligationStatus,
  type ObligationStatus,
} from '@/lib/obligations';

function titleCase(str: string) {
  return str
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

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
  const doneStatus: ObligationStatus =
    ob?.type === 'bill' ? 'paid' : ob?.type === 'renewal' ? 'handled' : 'completed';

  return (
    <GlassBackground>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 14, paddingBottom: 48 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          {ob ? (
            <View
              style={[
                styles.statusBadge,
                {
                  backgroundColor: isDone
                    ? Palette.sageSoft
                    : ob.is_overdue
                      ? Palette.crimsonSoft
                      : Palette.surfaceMuted,
                },
              ]}>
              <Text
                style={[
                  styles.statusBadgeText,
                  {
                    color: isDone
                      ? Palette.sage
                      : ob.is_overdue
                        ? Palette.crimson
                        : Palette.inkSecondary,
                  },
                ]}>
                {titleCase(ob.status)}
              </Text>
            </View>
          ) : null}
        </View>

        {!ob ? (
          <Text style={styles.muted}>Loading...</Text>
        ) : (
          <>
            <View style={styles.titleBlock}>
              <Text style={styles.eyebrow}>
                {titleCase(ob.type)} · {ob.category}
              </Text>
              <Text style={styles.heading}>{ob.title}</Text>
              {ob.amount !== null ? (
                <Text style={styles.heroAmount}>{formatMoney(ob.amount, ob.currency)}</Text>
              ) : null}
            </View>

            {/* Primary Action First — Effortless 1-Tap Resolution */}
            {!isDone ? (
              <PrimaryButton
                label={
                  ob.type === 'bill'
                    ? 'Mark as Paid'
                    : ob.type === 'renewal'
                      ? 'Mark as Handled'
                      : 'Mark Complete'
                }
                onPress={() => changeStatus(doneStatus)}
              />
            ) : (
              <PrimaryButton
                label="Reopen Obligation"
                variant="secondary"
                onPress={() => changeStatus('pending')}
              />
            )}

            {/* Receipt-Style Detail Card */}
            <GlassCard>
              <Row
                label={ob.type === 'event' ? 'Date' : 'Due'}
                value={formatDueLabel(ob)}
                danger={ob.is_overdue && !isDone}
                isFirst
              />
              {ob.provider_name ? <Row label="Provider" value={ob.provider_name} /> : null}
              {ob.start_at ? (
                <Row label="Starts" value={new Date(ob.start_at).toLocaleString('en-CA')} />
              ) : null}
              <Row label="Priority" value={titleCase(ob.priority)} />
              <Row label="Visibility" value={titleCase(ob.visibility ?? 'private')} />
              <Row label="Source" value={ob.created_via === 'ai' ? 'LifeAdmin AI' : 'Manual'} />
              {ob.description ? <Text style={styles.desc}>{ob.description}</Text> : null}
            </GlassCard>

            {/* Secondary Controls */}
            <GlassCard>
              <Text style={styles.cardTitle}>Manage</Text>
              <View style={styles.actionRow}>
                <GlassPill
                  label={ob.visibility === 'shared' ? 'Make Private' : 'Share with Household'}
                  dotColor={Palette.plum}
                  onPress={toggleShare}
                />
                {!isDone ? (
                  <GlassPill
                    label="Dismiss"
                    dotColor={Palette.inkMuted}
                    onPress={() => changeStatus('dismissed')}
                  />
                ) : null}
                {!isDone ? (
                  <GlassPill
                    label="Cancel"
                    dotColor={Palette.crimson}
                    onPress={() => changeStatus('cancelled')}
                  />
                ) : null}
              </View>
            </GlassCard>

            {/* Source Emails */}
            <GlassCard>
              <View style={styles.sectionHeader}>
                <View style={[styles.iconBadge, { backgroundColor: Palette.indigoSoft }]}>
                  <SymbolView
                    name={{ ios: 'envelope.open.fill', android: 'mail', web: 'mail' }}
                    tintColor={Palette.indigo}
                    size={13}
                  />
                </View>
                <Text style={styles.cardTitle}>Source Emails</Text>
              </View>
              {(ob.sources ?? []).length === 0 ? (
                <Text style={styles.muted}>Created manually — no linked email.</Text>
              ) : (
                ob.sources!.map((s, i) => (
                  <Pressable
                    key={i}
                    style={({ pressed }) => [
                      styles.sourceRow,
                      i === 0 && styles.sourceRowFirst,
                      pressed && { opacity: 0.65 },
                    ]}
                    onPress={() =>
                      s.email_messages?.gmail_permalink &&
                      Linking.openURL(s.email_messages.gmail_permalink)
                    }>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.sourceSubject}>
                        {s.email_messages?.subject || '(No subject)'}
                      </Text>
                      <Text style={styles.sourceMeta}>
                        {s.email_messages?.from_name || s.email_messages?.from_address} ·{' '}
                        {titleCase(s.relationship)}
                      </Text>
                    </View>
                    <SymbolView
                      name={{ ios: 'arrow.up.right', android: 'open_in_new', web: 'open_in_new' }}
                      tintColor={Palette.inkMuted}
                      size={13}
                    />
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

function Row({
  label,
  value,
  danger,
  isFirst = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
  isFirst?: boolean;
}) {
  return (
    <View style={[styles.row, isFirst && styles.rowFirst]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, danger && { color: Palette.crimson }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.sectionGap },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusBadge: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  statusBadgeText: { fontSize: 12, fontWeight: '700' },
  titleBlock: { gap: 4, paddingTop: 2 },
  eyebrow: { fontSize: 13, fontWeight: '600', color: Palette.inkMuted },
  heading: { fontSize: 27, fontWeight: '700', color: Palette.ink, letterSpacing: -0.6 },
  heroAmount: {
    fontSize: 32,
    fontWeight: '700',
    color: Palette.ink,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.8,
    marginTop: 4,
  },
  muted: { fontSize: 14, color: Palette.inkMuted },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
  },
  rowFirst: { borderTopWidth: 0, paddingTop: 2 },
  rowLabel: { fontSize: 13.5, color: Palette.inkMuted, fontWeight: '500' },
  rowValue: {
    fontSize: 14,
    color: Palette.ink,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
  desc: {
    fontSize: 13.5,
    color: Palette.inkSecondary,
    lineHeight: 20,
    marginTop: 10,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 8 },
  iconBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: Palette.ink, letterSpacing: -0.25 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
  },
  sourceRowFirst: { borderTopWidth: 0, paddingTop: 4 },
  sourceSubject: { fontSize: 14.5, fontWeight: '600', color: Palette.ink },
  sourceMeta: { fontSize: 12.5, color: Palette.inkMuted },
});
