import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import { formatDueLabel, formatMoney, type Obligation } from '@/lib/obligations';

const TYPE_COLORS: Record<string, string> = {
  bill: '#059669',
  renewal: '#D97706',
  task: '#7C3AED',
  event: '#0284C7',
};

interface Props {
  obligation: Obligation;
  onPrimaryAction?: (ob: Obligation) => void;
  primaryLabel?: string;
  showActions?: boolean;
}

export function ObligationRow({ obligation: ob, onPrimaryAction, showActions = true }: Props) {
  const color = TYPE_COLORS[ob.type] ?? '#64748B';
  const isDone = ['completed', 'paid', 'handled'].includes(ob.status);

  const subtitleParts: string[] = [];
  if (ob.provider_name) subtitleParts.push(ob.provider_name);
  subtitleParts.push(formatDueLabel(ob));

  return (
    <Pressable
      onPress={() => router.push(`/obligation/${ob.id}`)}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      {/* Left: 1-tap completion circle */}
      {showActions && onPrimaryAction ? (
        <Pressable
          hitSlop={10}
          onPress={(e) => {
            e.stopPropagation();
            if (!isDone) onPrimaryAction(ob);
          }}
          style={[
            styles.checkCircle,
            { borderColor: isDone ? '#059669' : color },
            isDone && styles.checkCircleDone,
          ]}>
          {isDone ? (
            <SymbolView
              name={{ ios: 'checkmark', android: 'check', web: 'check' }}
              tintColor="#FFFFFF"
              size={12}
            />
          ) : null}
        </Pressable>
      ) : (
        <View style={[styles.typeDot, { backgroundColor: color }]} />
      )}

      {/* Center: Crisp 2-line title + subtitle */}
      <View style={styles.center}>
        <Text style={[styles.title, isDone && styles.titleDone]} numberOfLines={1}>
          {ob.title}
        </Text>
        <Text
          style={[styles.subtitle, ob.is_overdue && !isDone && styles.subtitleOverdue]}
          numberOfLines={1}>
          {subtitleParts.join(' • ')}
        </Text>
      </View>

      {/* Right: Tabular amount + chevron */}
      <View style={styles.right}>
        {ob.amount !== null && ob.amount !== undefined ? (
          <Text style={[styles.amount, { color: isDone ? '#64748B' : '#0F172A' }]}>
            {formatMoney(ob.amount, ob.currency)}
          </Text>
        ) : null}
        <Text style={styles.chevron}>›</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.28)',
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.6)',
  },
  checkCircleDone: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  typeDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginHorizontal: 7,
  },
  center: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0F172A',
  },
  titleDone: {
    textDecorationLine: 'line-through',
    color: '#64748B',
  },
  subtitle: {
    fontSize: 12,
    color: '#64748B',
  },
  subtitleOverdue: {
    color: '#DC2626',
    fontWeight: '600',
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  amount: {
    fontSize: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  chevron: {
    fontSize: 18,
    color: '#94A3B8',
    fontWeight: '500',
  },
});
