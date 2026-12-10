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
  LuminousCard,
  PrimaryButton,
} from '@/components/ui/Glass';
import { Fonts, Palette, Radii, Spacing } from '@/constants/theme';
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
                  backgroundColor:
                    ob.is_overdue && !isDone
                      ? Palette.errorContainer
                      : 'rgba(29, 78, 216, 0.85)',
                },
              ]}>
              <Text
                style={[
                  styles.statusBadgeText,
                  {
                    color: ob.is_overdue && !isDone ? Palette.error : Palette.onSecondary,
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

            {/* Full-Width Cobalt Primary Action */}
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

            {/* Attributes Glass Card with Luminous Inner Card */}
            <GlassCard>
              <LuminousCard tone={ob.is_overdue && !isDone ? 'error' : 'ice'}>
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
                <Row
                  label="Source"
                  value={
                    ob.created_via === 'ai'
                      ? `From Gmail${ob.provider_name ? ` · ${ob.provider_name}` : ''}`
                      : 'Added manually'
                  }
                />
                {ob.description ? <Text style={styles.desc}>{ob.description}</Text> : null}
              </LuminousCard>
            </GlassCard>

            {/* Manage Glass Card */}
            <GlassCard>
              <Text style={styles.cardTitle}>Manage</Text>
              <View style={styles.actionRow}>
                <GlassPill
                  label={ob.visibility === 'shared' ? 'Make Private' : 'Share with Household'}
                  dotColor={Palette.secondary}
                  tone="ice"
                  onPress={toggleShare}
                />
                {!isDone ? (
                  <GlassPill
                    label="Dismiss"
                    dotColor={Palette.outline}
                    tone="light"
                    onPress={() => changeStatus('dismissed')}
                  />
                ) : null}
                {!isDone ? (
                  <GlassPill
                    label="Cancel"
                    dotColor={Palette.error}
                    tone="error"
                    onPress={() => changeStatus('cancelled')}
                  />
                ) : null}
              </View>
            </GlassCard>

            {/* Source Emails Glass Card */}
            <GlassCard>
              <View style={styles.sectionHeader}>
                <View style={styles.cobaltBadge}>
                  <SymbolView
                    name={{ ios: 'envelope.open.fill', android: 'mail', web: 'mail' }}
                    tintColor={Palette.onSecondary}
                    size={16}
                  />
                </View>
                <Text style={styles.cardTitle}>Source Emails</Text>
              </View>
              {(ob.sources ?? []).length === 0 ? (
                <Text style={styles.muted}>Created manually — no linked email.</Text>
              ) : (
                <View style={{ gap: 8 }}>
                  {ob.sources!.map((s, i) => (
                    <Pressable
                      key={i}
                      onPress={() =>
                        s.email_messages?.gmail_permalink &&
                        Linking.openURL(s.email_messages.gmail_permalink)
                      }
                      style={({ pressed }) => pressed && { opacity: 0.82 }}>
                      <LuminousCard style={styles.sourceRow}>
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
                          tintColor={Palette.secondary}
                          size={15}
                        />
                      </LuminousCard>
                    </Pressable>
                  ))}
                </View>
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
      <Text style={[styles.rowValue, danger && { color: Palette.error }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.lg },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusBadge: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(219, 234, 254, 0.5)',
    justifyContent: 'center',
  },
  statusBadgeText: { fontFamily: Fonts.bodySemiBold, fontSize: 12 },
  titleBlock: { gap: 4 },
  eyebrow: { fontFamily: Fonts.bodySemiBold, fontSize: 12, color: Palette.secondaryContainer },
  heading: {
    fontFamily: Fonts.display,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.2,
    color: Palette.onBackground,
  },
  heroAmount: {
    fontFamily: Fonts.display,
    fontSize: 28,
    lineHeight: 34,
    color: Palette.onBackground,
    fontVariant: ['tabular-nums'],
    marginTop: 4,
  },
  muted: { fontFamily: Fonts.body, fontSize: 14, color: Palette.secondaryContainer },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(29, 78, 216, 0.16)',
  },
  rowFirst: { borderTopWidth: 0, paddingTop: 2 },
  rowLabel: { fontFamily: Fonts.body, fontSize: 14, color: Palette.onSecondaryContainer },
  rowValue: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 14.5,
    color: Palette.onSurface,
    flexShrink: 1,
    textAlign: 'right',
  },
  desc: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Palette.onSurface,
    lineHeight: 20,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(29, 78, 216, 0.16)',
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  cobaltBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Palette.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontFamily: Fonts.title, fontSize: 17, color: Palette.onBackground },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sourceSubject: { fontFamily: Fonts.bodySemiBold, fontSize: 15, color: Palette.onSurface },
  sourceMeta: { fontFamily: Fonts.body, fontSize: 13, color: Palette.onSecondaryContainer },
});
