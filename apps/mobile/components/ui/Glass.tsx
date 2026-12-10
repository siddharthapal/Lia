import { useEffect, useState, type PropsWithChildren } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';

import { Fonts, Palette, Radii, Shadow, Spacing } from '@/constants/theme';
import { hapticLight, hapticSelection } from '@/lib/haptics';

const SPRING_TAP = { damping: 18, stiffness: 380, mass: 0.6 };
const SPRING_SLIDE = { damping: 22, stiffness: 260, mass: 0.7 };
export const LAYOUT_SPRING = LinearTransition.springify().damping(20).stiffness(210);

const AnimatedPressableBase = Animated.createAnimatedComponent(Pressable);

export function AnimatedScalePressable({
  children,
  onPress,
  disabled,
  style,
  scaleTo = 0.96,
  hitSlop,
  accessibilityLabel,
  haptic = false,
}: PropsWithChildren<{
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  hitSlop?: number;
  accessibilityLabel?: string;
  haptic?: boolean;
}>) {
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressableBase
      onPress={() => {
        if (haptic) hapticLight();
        onPress?.();
      }}
      onPressIn={() => {
        if (!disabled) scale.value = withSpring(scaleTo, SPRING_TAP);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, SPRING_TAP);
      }}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityLabel={accessibilityLabel}
      style={[animStyle, style]}>
      {children}
    </AnimatedPressableBase>
  );
}

export function GlassBackground({ children }: PropsWithChildren) {
  return (
    <View style={styles.bgRoot}>
      <LinearGradient
        colors={['#0B0F1A', '#0F172A', '#0B0F1A']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Vibrant Ambient Mesh Orbs (Cobalt, Amber, Indigo, Rose) */}
      <LinearGradient
        colors={['rgba(29, 78, 216, 0.72)', 'rgba(29, 78, 216, 0)']}
        start={{ x: 0.2, y: 0.2 }}
        end={{ x: 1, y: 1 }}
        style={[styles.orb, styles.orbCobalt]}
      />
      <LinearGradient
        colors={['rgba(251, 146, 60, 0.48)', 'rgba(251, 146, 60, 0)']}
        start={{ x: 0.8, y: 0.2 }}
        end={{ x: 0, y: 1 }}
        style={[styles.orb, styles.orbAmber]}
      />
      <LinearGradient
        colors={['rgba(99, 102, 241, 0.52)', 'rgba(99, 102, 241, 0)']}
        start={{ x: 0.8, y: 0.5 }}
        end={{ x: 0, y: 0.5 }}
        style={[styles.orb, styles.orbIndigo]}
      />
      <LinearGradient
        colors={['rgba(244, 63, 94, 0.36)', 'rgba(244, 63, 94, 0)']}
        start={{ x: 0.1, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={[styles.orb, styles.orbRose]}
      />
      {children}
    </View>
  );
}

interface GlassCardProps extends PropsWithChildren {
  style?: StyleProp<ViewStyle>;
  intensity?: number;
  padded?: boolean;
}

export function GlassCard({
  children,
  style,
  intensity = 42,
  padded = true,
}: GlassCardProps) {
  return (
    <Animated.View layout={LAYOUT_SPRING} style={[styles.cardOuter, style]}>
      <BlurView intensity={intensity} tint="dark" style={styles.cardBlur}>
        <View style={[styles.cardInner, padded && styles.cardPadded]}>{children}</View>
      </BlurView>
    </Animated.View>
  );
}

interface LuminousCardProps extends PropsWithChildren {
  tone?: 'ice' | 'error';
  style?: StyleProp<ViewStyle>;
}

export function LuminousCard({ children, tone = 'ice', style }: LuminousCardProps) {
  const isError = tone === 'error';
  return (
    <LinearGradient
      colors={
        isError
          ? [Palette.surfaceLowest95, Palette.luminousErrorEnd]
          : [Palette.surfaceLowest95, Palette.luminousIceEnd]
      }
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.luminousCard,
        { borderColor: isError ? Palette.luminousErrorBorder : Palette.luminousBorder },
        style,
      ]}>
      {children}
    </LinearGradient>
  );
}

interface GlassPillProps {
  label: string;
  active?: boolean;
  dotColor?: string;
  tone?: 'glass' | 'light' | 'ice' | 'error';
  onPress?: () => void;
}

export function GlassPill({
  label,
  active = false,
  dotColor,
  tone = 'glass',
  onPress,
}: GlassPillProps) {
  const isLight = !active && tone === 'light';
  const isIce = !active && tone === 'ice';
  const isError = !active && tone === 'error';

  const content = (
    <View
      style={[
        styles.pill,
        active && styles.pillActive,
        isLight && styles.pillLight,
        isIce && styles.pillIce,
        isError && styles.pillError,
      ]}>
      {dotColor ? (
        <View
          style={[
            styles.dot,
            { backgroundColor: active ? Palette.secondaryContainer : dotColor },
          ]}
        />
      ) : null}
      <Text
        style={[
          styles.pillText,
          active && styles.pillTextActive,
          isLight && styles.pillTextLight,
          isIce && styles.pillTextIce,
          isError && styles.pillTextError,
        ]}>
        {label}
      </Text>
    </View>
  );

  if (onPress) {
    return (
      <AnimatedScalePressable onPress={onPress} scaleTo={0.95} haptic>
        {content}
      </AnimatedScalePressable>
    );
  }
  return content;
}

interface GlassSegmentProps<T extends string> {
  options: readonly T[];
  value: T;
  onChange: (val: T) => void;
  badges?: Partial<Record<T, number>>;
}

export function GlassSegment<T extends string>({
  options,
  value,
  onChange,
  badges,
}: GlassSegmentProps<T>) {
  const [trackWidth, setTrackWidth] = useState(0);
  const activeIdx = Math.max(0, options.indexOf(value));
  const translateX = useSharedValue(0);

  const innerWidth = Math.max(0, trackWidth - 8);
  const gapTotal = Math.max(0, (options.length - 1) * 4);
  const itemWidth = options.length > 0 ? (innerWidth - gapTotal) / options.length : 0;

  useEffect(() => {
    if (itemWidth > 0) {
      translateX.value = withSpring(activeIdx * (itemWidth + 4), SPRING_SLIDE);
    }
  }, [activeIdx, itemWidth, translateX]);

  const sliderStyle = useAnimatedStyle(() => ({
    width: itemWidth,
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <View
      style={styles.segmentOuter}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}>
      <BlurView intensity={35} tint="dark" style={StyleSheet.absoluteFill} />
      <View style={styles.segmentTrack}>
        {itemWidth > 0 ? (
          <Animated.View style={[styles.segmentSlider, sliderStyle]} />
        ) : null}
        {options.map((opt) => {
          const active = opt === value;
          const count = badges?.[opt];
          return (
            <Pressable
              key={opt}
              onPress={() => {
                if (!active) hapticSelection();
                onChange(opt);
              }}
              style={[
                styles.segmentItem,
                itemWidth <= 0 && active && styles.segmentItemActiveFallback,
              ]}>
              <Text
                style={[
                  styles.segmentText,
                  options.length >= 4 && { fontSize: 12 },
                  active && styles.segmentTextActive,
                ]}>
                {opt}
                {count && count > 0 ? ` · ${count}` : ''}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'glass' | 'danger';
  style?: StyleProp<ViewStyle>;
}

export function PrimaryButton({
  label,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  style,
}: PrimaryButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <AnimatedScalePressable
      onPress={onPress}
      disabled={isDisabled}
      scaleTo={0.97}
      haptic
      style={[
        styles.btnBase,
        variant === 'primary' && styles.btnPrimary,
        variant === 'secondary' && styles.btnSecondary,
        variant === 'glass' && styles.btnGlass,
        variant === 'danger' && styles.btnDanger,
        isDisabled && { opacity: 0.5 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator
          size="small"
          color={
            variant === 'secondary'
              ? Palette.onSurface
              : variant === 'danger'
                ? Palette.error
                : Palette.onSecondary
          }
        />
      ) : (
        <Text
          style={[
            styles.btnText,
            variant === 'primary' && styles.btnTextPrimary,
            variant === 'secondary' && styles.btnTextSecondary,
            variant === 'glass' && styles.btnTextGlass,
            variant === 'danger' && styles.btnTextDanger,
          ]}>
          {label}
        </Text>
      )}
    </AnimatedScalePressable>
  );
}

export function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <AnimatedScalePressable
      onPress={onPress}
      hitSlop={8}
      scaleTo={0.94}
      haptic
      style={styles.backBtn}>
      <SymbolView
        name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
        tintColor={Palette.onBackground}
        size={14}
      />
      <Text style={styles.backText}>Back</Text>
    </AnimatedScalePressable>
  );
}

export function QuickAddButton({ onPress }: { onPress: () => void }) {
  return (
    <AnimatedScalePressable
      onPress={onPress}
      scaleTo={0.91}
      haptic
      accessibilityLabel="Quick add item"
      style={styles.quickAddBtn}>
      <SymbolView
        name={{ ios: 'plus', android: 'add', web: 'add' }}
        tintColor={Palette.onSecondary}
        size={18}
      />
    </AnimatedScalePressable>
  );
}

const styles = StyleSheet.create({
  bgRoot: {
    flex: 1,
    backgroundColor: Palette.meshNavy,
  },
  orb: {
    position: 'absolute',
    borderRadius: 999,
  },
  orbCobalt: {
    width: 340,
    height: 340,
    top: -60,
    left: -90,
  },
  orbAmber: {
    width: 300,
    height: 300,
    top: 30,
    right: -110,
  },
  orbIndigo: {
    width: 320,
    height: 320,
    top: 360,
    right: -100,
  },
  orbRose: {
    width: 280,
    height: 280,
    top: 380,
    left: -100,
  },
  cardOuter: {
    borderRadius: Radii.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Palette.glassBorder,
    ...Shadow.glassShell,
  },
  cardBlur: {
    overflow: 'hidden',
  },
  cardInner: {
    backgroundColor: Palette.glassShell,
  },
  cardPadded: {
    padding: Spacing.lg,
  },
  luminousCard: {
    borderRadius: Radii.md,
    borderWidth: 1,
    padding: Spacing.md,
    ...Shadow.innerCard,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radii.pill,
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassBorder,
  },
  pillActive: {
    backgroundColor: Palette.secondary,
    borderColor: 'rgba(219, 234, 254, 0.5)',
  },
  pillLight: {
    backgroundColor: Palette.surfaceLowest90,
    borderColor: 'rgba(255, 255, 255, 0.65)',
  },
  pillIce: {
    backgroundColor: Palette.secondaryContainer,
    borderColor: Palette.luminousBorder,
  },
  pillError: {
    backgroundColor: Palette.errorContainer,
    borderColor: Palette.luminousErrorBorder,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 99,
  },
  pillText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 13,
    color: Palette.onBackground,
  },
  pillTextActive: {
    color: Palette.onSecondary,
  },
  pillTextLight: {
    color: Palette.onSurface,
  },
  pillTextIce: {
    color: Palette.onSecondaryContainer,
  },
  pillTextError: {
    color: Palette.error,
  },
  segmentOuter: {
    borderRadius: Radii.pill,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Palette.glassBorder,
  },
  segmentTrack: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    backgroundColor: Palette.glassControl,
    position: 'relative',
  },
  segmentSlider: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    left: 4,
    borderRadius: Radii.pill,
    backgroundColor: Palette.secondary,
  },
  segmentItem: {
    flex: 1,
    minHeight: 42,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentItemActiveFallback: {
    backgroundColor: Palette.secondary,
  },
  segmentText: {
    width: '100%',
    textAlign: 'center',
    fontFamily: Fonts.bodySemiBold,
    fontSize: 13.5,
    color: Palette.onBackgroundMuted,
  },
  segmentTextActive: {
    color: Palette.onSecondary,
  },
  btnBase: {
    minHeight: 46,
    borderRadius: Radii.pill,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: {
    backgroundColor: Palette.secondary,
    borderWidth: 1,
    borderColor: 'rgba(219, 234, 254, 0.45)',
  },
  btnSecondary: {
    backgroundColor: Palette.surfaceLowest90,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.65)',
  },
  btnGlass: {
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassBorder,
  },
  btnDanger: {
    backgroundColor: Palette.errorContainer,
    borderWidth: 1,
    borderColor: Palette.luminousErrorBorder,
  },
  btnText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 14,
  },
  btnTextPrimary: {
    color: Palette.onSecondary,
  },
  btnTextSecondary: {
    color: Palette.onSurface,
  },
  btnTextGlass: {
    color: Palette.onBackground,
  },
  btnTextDanger: {
    color: Palette.error,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: Radii.pill,
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassBorder,
  },
  backText: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 14,
    color: Palette.onBackground,
  },
  quickAddBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Palette.secondary,
    borderWidth: 1,
    borderColor: 'rgba(219, 234, 254, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadow.innerCard,
  },
});
