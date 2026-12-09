import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import { Palette } from '@/constants/theme';
import { formatDueLabel, formatMoney, type Obligation } from '@/lib/obligations';

const TYPE_ACCENTS: Record<string, { color: string; bg: string }> = {
  bill: { color: Palette.sage, bg: Palette.sageSoft },
  renewal: { color: Palette.ochre, bg: Palette.ochreSoft },
  task: { color: Palette.plum, bg: Palette.plumSoft },
  event: { color: Palette.indigo, bg: Palette.indigoSoft },
};

interface Props {
  obligation: Obligation;
  onPrimaryAction?: (ob: Obligation) => void;
  primaryLabel?: string;
  showActions?: boolean;
  isFirst?: boolean;
}

export function ObligationRow({
  obligation: ob,
  onPrimaryAction,
  showActions = true,
  isFirst = false,
}: Props) {
  const accent = TYPE_ACCENTS[ob.type] ?? { color: Palette.inkMuted, bg: Palette.surfaceMuted };
  const isDone = ['completed', 'paid', 'handled'].includes(ob.status);

  const subtitleParts: string[] = [];
  if (ob.provider_name) subtitleParts.push(ob.provider_name);
  subtitleParts.push(formatDueLabel(ob));

  return (
    <Pressable
      onPress={() => router.push(`/obligation/${ob.id}`)}
      style={({ pressed }) => [
        styles.row,
        isFirst && styles.rowFirst,
        pressed && { opacity: 0.65 },
      ]}>
      {/* Left: Tactile 1-tap completion circle */}
      {showActions && onPrimaryAction ? (
        <Pressable
          hitSlop={10}
          onPress={(e) => {
            e.stopPropagation();
            if (!isDone) onPrimaryAction(ob);
          }}
          style={[
            styles.checkCircle,
            { borderColor: isDone ? Palette.sage : ob.is_overdue ? Palette.crimson : accent.color },
            isDone && styles.checkCircleDone,
          ]}>
          {isDone ? (
            <SymbolView
              name={{ ios: 'checkmark', android: 'check', web: 'check' }}
              tintColor="#FFFFFF"
              size={11}
            />
          ) : null}
        </Pressable>
      ) : (
        <View style={[styles.typeDot, { backgroundColor: accent.color }]} />
      )}

      {/* Center: Clean editorial 2-line hierarchy */}
      <View style={styles.center}>
        <Text style={[styles.title, isDone && styles.titleDone]} numberOfLines={1}>
          {ob.title}
        </Text>
        <View style={styles.subRow}>
          {ob.visibility === 'shared' ? (
            <View style={styles.sharedBadge}>
              <Text style={styles.sharedBadgeText}>Shared</Text>
            </View>
          ) : null}
          <Text
            style={[styles.subtitle, ob.is_overdue && !isDone && styles.subtitleOverdue]}
            numberOfLines={1}>
            {subtitleParts.join(' · ')}
          </Text>
        </View>
      </View>

      {/* Right: Tabular amount + crisp SF chevron */}
      <View style={styles.right}>
        {ob.amount !== null && ob.amount !== undefined ? (
          <Text style={[styles.amount, isDone && styles.amountDone]}>
            {formatMoney(ob.amount, ob.currency)}
          </Text>
        ) : null}
        <SymbolView
          name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
          tintColor={Palette.inkFaint}
          size={12}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingVertical: 13,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
  },
  rowFirst: {
    borderTopWidth: 0,
    paddingTop: 6,
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.75,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  checkCircleDone: {
    backgroundColor: Palette.sage,
    borderColor: Palette.sage,
  },
  typeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginHorizontal: 7,
  },
  center: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: Palette.ink,
    letterSpacing: -0.2,
  },
  titleDone: {
    textDecorationLine: 'line-through',
    color: Palette.inkMuted,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sharedBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    backgroundColor: Palette.plumSoft,
  },
  sharedBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: Palette.plum,
  },
  subtitle: {
    fontSize: 12.5,
    color: Palette.inkMuted,
    flexShrink: 1,
  },
  subtitleOverdue: {
    color: Palette.crimson,
    fontWeight: '600',
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  amount: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Palette.ink,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.2,
  },
  amountDone: {
    color: Palette.inkMuted,
    fontWeight: '600',
  },
});
