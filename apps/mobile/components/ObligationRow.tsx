import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeInDown,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import { Fonts, Palette, Radii, Shadow } from '@/constants/theme';
import { hapticSuccess } from '@/lib/haptics';
import { formatDueLabel, formatMoney, type Obligation } from '@/lib/obligations';

interface Props {
  obligation: Obligation;
  onPrimaryAction?: (ob: Obligation) => void;
  primaryLabel?: string;
  showActions?: boolean;
  isFirst?: boolean;
}

const SPRING_ROW = { damping: 18, stiffness: 360, mass: 0.6 };

export function ObligationRow({
  obligation: ob,
  onPrimaryAction,
  showActions = true,
}: Props) {
  const isDone = ['completed', 'paid', 'handled'].includes(ob.status);
  const isOverdue = ob.is_overdue && !isDone;
  const scale = useSharedValue(1);

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const subtitleParts: string[] = [];
  if (ob.provider_name) subtitleParts.push(ob.provider_name);
  subtitleParts.push(formatDueLabel(ob));

  const accentColor = isOverdue ? Palette.error : Palette.secondary;
  const gradientColors: [string, string] = isOverdue
    ? [Palette.surfaceLowest95, Palette.luminousErrorEnd]
    : [Palette.surfaceLowest95, Palette.luminousIceEnd];

  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      exiting={FadeOut.duration(160)}
      layout={LinearTransition.springify().damping(20).stiffness(210)}
      style={[styles.outer, pressStyle, isDone && { opacity: 0.78 }]}>
      <Pressable
        onPress={() => router.push(`/obligation/${ob.id}`)}
        onPressIn={() => {
          scale.value = withSpring(0.98, SPRING_ROW);
        }}
        onPressOut={() => {
          scale.value = withSpring(1, SPRING_ROW);
        }}>
        <LinearGradient
          colors={gradientColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[
            styles.row,
            { borderColor: isOverdue ? Palette.luminousErrorBorder : Palette.luminousBorder },
          ]}>
          {/* Left: 44x44 tap target around 24x24 completion circle */}
          {showActions && onPrimaryAction ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                if (!isDone) {
                  hapticSuccess();
                  onPrimaryAction(ob);
                }
              }}
              style={styles.checkHitArea}>
              <View
                style={[
                  styles.checkCircle,
                  { borderColor: isDone ? Palette.secondary : accentColor },
                  isDone && styles.checkCircleDone,
                ]}>
                {isDone ? (
                  <SymbolView
                    name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                    tintColor={Palette.onSecondary}
                    size={12}
                  />
                ) : null}
              </View>
            </Pressable>
          ) : (
            <View style={[styles.typeDot, { backgroundColor: accentColor }]} />
          )}

          {/* Center: Crisp Instrument Sans title & metadata */}
          <View style={styles.center}>
            <Text style={[styles.title, isDone && styles.titleDone]} numberOfLines={2}>
              {ob.title}
            </Text>
            <View style={styles.subRow}>
              {ob.visibility === 'shared' ? (
                <View style={styles.sharedBadge}>
                  <Text style={styles.sharedBadgeText}>Shared</Text>
                </View>
              ) : null}
              <Text
                style={[styles.subtitle, isOverdue && styles.subtitleOverdue]}
                numberOfLines={1}>
                {subtitleParts.join(' · ')}
              </Text>
            </View>
          </View>

          {/* Right: Rounded white tabular amount pill + chevron */}
          <View style={styles.right}>
            {ob.amount !== null && ob.amount !== undefined ? (
              <View style={styles.amountPill}>
                <Text style={[styles.amount, isDone && styles.amountDone]}>
                  {formatMoney(ob.amount, ob.currency)}
                </Text>
              </View>
            ) : null}
            <SymbolView
              name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
              tintColor={accentColor}
              size={13}
            />
          </View>
        </LinearGradient>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outer: {
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: Radii.md,
    borderWidth: 1,
    ...Shadow.innerCard,
  },
  checkHitArea: {
    width: 36,
    height: 40,
    marginLeft: -6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.surfaceLowest90,
  },
  checkCircleDone: {
    backgroundColor: Palette.secondary,
    borderColor: Palette.secondary,
  },
  typeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginHorizontal: 4,
  },
  center: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Palette.onSurface,
  },
  titleDone: {
    textDecorationLine: 'line-through',
    color: Palette.onSurfaceVariant,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sharedBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 99,
    backgroundColor: Palette.secondary,
  },
  sharedBadgeText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 10,
    color: Palette.onSecondary,
  },
  subtitle: {
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.onSecondaryContainer,
    flexShrink: 1,
    fontVariant: ['tabular-nums'],
  },
  subtitleOverdue: {
    color: Palette.error,
    fontFamily: Fonts.bodyMedium,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  amountPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.pill,
    backgroundColor: Palette.surfaceLowest90,
    ...Shadow.innerCard,
  },
  amount: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 14,
    color: Palette.onSurface,
    fontVariant: ['tabular-nums'],
  },
  amountDone: {
    color: Palette.onSurfaceVariant,
  },
});
