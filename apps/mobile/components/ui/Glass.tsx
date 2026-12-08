import type { PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

export function GlassBackground({ children }: PropsWithChildren) {
  return (
    <View style={styles.bgRoot}>
      <LinearGradient
        colors={['#F0F7FF', '#EEF2FF', '#ECFDF5']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Soft pastel ambient orbs for light frosted-glass refraction */}
      <LinearGradient
        colors={['rgba(56, 189, 248, 0.28)', 'rgba(56, 189, 248, 0)']}
        style={[styles.orb, styles.orbTopLeft]}
      />
      <LinearGradient
        colors={['rgba(167, 139, 250, 0.24)', 'rgba(167, 139, 250, 0)']}
        style={[styles.orb, styles.orbMidRight]}
      />
      <LinearGradient
        colors={['rgba(52, 211, 153, 0.22)', 'rgba(52, 211, 153, 0)']}
        style={[styles.orb, styles.orbBottomLeft]}
      />
      {children}
    </View>
  );
}

interface GlassCardProps extends PropsWithChildren {
  style?: ViewStyle;
  intensity?: number;
  accentColor?: string;
}

export function GlassCard({
  children,
  style,
  intensity = 55,
  accentColor,
}: GlassCardProps) {
  return (
    <View style={[styles.cardOuter, style]}>
      <BlurView intensity={intensity} tint="light" style={styles.cardBlur}>
        <LinearGradient
          colors={['rgba(255, 255, 255, 0.72)', 'rgba(255, 255, 255, 0.45)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.cardOverlay}
        >
          {accentColor ? (
            <View style={[styles.accentBar, { backgroundColor: accentColor }]} />
          ) : null}
          {children}
        </LinearGradient>
      </BlurView>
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
      {dotColor ? <View style={[styles.dot, { backgroundColor: dotColor }]} /> : null}
      <Text style={[styles.pillText, active && styles.pillTextActive]}>{label}</Text>
    </View>
  );

  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.75 }}>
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
              {count && count > 0 ? ` (${count})` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bgRoot: {
    flex: 1,
    backgroundColor: '#F0F7FF',
  },
  orb: {
    position: 'absolute',
    borderRadius: 999,
  },
  orbTopLeft: {
    width: 320,
    height: 320,
    top: -70,
    left: -90,
  },
  orbMidRight: {
    width: 290,
    height: 290,
    top: 210,
    right: -95,
  },
  orbBottomLeft: {
    width: 280,
    height: 280,
    bottom: 50,
    left: -70,
  },
  cardOuter: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 4,
  },
  cardBlur: {
    overflow: 'hidden',
  },
  cardOverlay: {
    padding: 16,
  },
  accentBar: {
    position: 'absolute',
    left: 0,
    top: 16,
    bottom: 16,
    width: 3.5,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.90)',
  },
  pillActive: {
    backgroundColor: 'rgba(14, 165, 233, 0.16)',
    borderColor: 'rgba(2, 132, 199, 0.45)',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 99,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  pillTextActive: {
    color: '#0369A1',
  },
  segmentTrack: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 14,
    backgroundColor: 'rgba(148, 163, 184, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.75)',
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentItemActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 2,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  segmentTextActive: {
    color: '#0F172A',
    fontWeight: '700',
  },
});
