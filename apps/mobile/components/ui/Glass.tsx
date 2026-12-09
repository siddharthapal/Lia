import type { PropsWithChildren } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';

import { Palette, Radii, Shadow, Spacing } from '@/constants/theme';

export function GlassBackground({ children }: PropsWithChildren) {
  return (
    <View style={styles.bgRoot}>
      <LinearGradient
        colors={['#FAF9F6', '#F4F2EC', '#EFECE5']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.4, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Whisper-soft warm champagne sheen — refined depth without neon noise */}
      <LinearGradient
        colors={['rgba(214, 211, 204, 0.28)', 'rgba(214, 211, 204, 0)']}
        style={[styles.sheen, styles.sheenTopRight]}
      />
      <LinearGradient
        colors={['rgba(226, 232, 240, 0.22)', 'rgba(226, 232, 240, 0)']}
        style={[styles.sheen, styles.sheenBottomLeft]}
      />
      {children}
    </View>
  );
}

interface GlassCardProps extends PropsWithChildren {
  style?: ViewStyle;
  intensity?: number;
  accentColor?: string;
  padded?: boolean;
}

export function GlassCard({
  children,
  style,
  padded = true,
}: GlassCardProps) {
  return (
    <View style={[styles.cardOuter, padded && styles.cardPadded, style]}>
      {children}
    </View>
  );
}

interface GlassPillProps {
  label: string;
  active?: boolean;
  dotColor?: string;
  onPress?: () => void;
}

export function GlassPill({ label, active = false, dotColor, onPress }: GlassPillProps) {
  const content = (
    <View style={[styles.pill, active && styles.pillActive]}>
      {dotColor ? (
        <View
          style={[
            styles.dot,
            { backgroundColor: active ? '#FAFAF9' : dotColor },
          ]}
        />
      ) : null}
      <Text style={[styles.pillText, active && styles.pillTextActive]}>{label}</Text>
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => pressed && { opacity: 0.72, transform: [{ scale: 0.98 }] }}>
        {content}
      </Pressable>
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
  return (
    <View style={styles.segmentTrack}>
      {options.map((opt) => {
        const active = opt === value;
        const count = badges?.[opt];
        return (
          <Pressable
            key={opt}
            onPress={() => onChange(opt)}
            style={[styles.segmentItem, active && styles.segmentItemActive]}>
            <Text
              style={[styles.segmentText, active && styles.segmentTextActive]}
              numberOfLines={1}>
              {opt}
              {count && count > 0 ? ` · ${count}` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
  style?: ViewStyle;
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
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.btnBase,
        variant === 'primary' && styles.btnPrimary,
        variant === 'secondary' && styles.btnSecondary,
        variant === 'danger' && styles.btnDanger,
        isDisabled && { opacity: 0.5 },
        pressed && !isDisabled && { opacity: 0.86, transform: [{ scale: 0.99 }] },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' ? Palette.inkInverse : Palette.ink}
        />
      ) : (
        <Text
          style={[
            styles.btnText,
            variant === 'primary' && styles.btnTextPrimary,
            variant === 'secondary' && styles.btnTextSecondary,
            variant === 'danger' && styles.btnTextDanger,
          ]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.65 }]}>
      <SymbolView
        name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
        tintColor={Palette.ink}
        size={14}
      />
      <Text style={styles.backText}>Back</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bgRoot: {
    flex: 1,
    backgroundColor: Palette.canvas,
  },
  sheen: {
    position: 'absolute',
    borderRadius: 999,
  },
  sheenTopRight: {
    width: 340,
    height: 340,
    top: -110,
    right: -110,
  },
  sheenBottomLeft: {
    width: 300,
    height: 300,
    bottom: 20,
    left: -100,
  },
  cardOuter: {
    borderRadius: Radii.lg,
    backgroundColor: Palette.surfaceElevated,
    borderWidth: 1,
    borderColor: Palette.border,
    ...Shadow.card,
  },
  cardPadded: {
    padding: Spacing.cardPad,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: Radii.pill,
    backgroundColor: Palette.surfaceMuted,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  pillActive: {
    backgroundColor: Palette.primary,
    borderColor: Palette.primary,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  pillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Palette.inkSecondary,
    letterSpacing: -0.1,
  },
  pillTextActive: {
    color: Palette.inkInverse,
  },
  segmentTrack: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: Radii.md,
    backgroundColor: 'rgba(24, 24, 27, 0.055)',
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: Radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentItemActive: {
    backgroundColor: Palette.surface,
    ...Shadow.pill,
  },
  segmentText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Palette.inkMuted,
    letterSpacing: -0.1,
  },
  segmentTextActive: {
    color: Palette.ink,
    fontWeight: '700',
  },
  btnBase: {
    borderRadius: Radii.md,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: {
    backgroundColor: Palette.primary,
  },
  btnSecondary: {
    backgroundColor: Palette.surfaceMuted,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
  },
  btnDanger: {
    backgroundColor: Palette.crimsonSoft,
  },
  btnText: {
    fontSize: 14.5,
    fontWeight: '600',
    letterSpacing: -0.15,
  },
  btnTextPrimary: {
    color: Palette.inkInverse,
  },
  btnTextSecondary: {
    color: Palette.ink,
  },
  btnTextDanger: {
    color: Palette.crimson,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radii.pill,
    backgroundColor: Palette.surfaceElevated,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  backText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Palette.ink,
  },
});
