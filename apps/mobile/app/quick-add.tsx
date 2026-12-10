import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  GlassBackground,
  GlassCard,
  GlassPill,
  GlassSegment,
  LuminousCard,
  PrimaryButton,
} from '@/components/ui/Glass';
import { Fonts, Palette, Radii, Spacing } from '@/constants/theme';
import { apiRequest } from '@/lib/api';
import { shareObligation } from '@/lib/obligations';

const TYPE_OPTIONS = ['Bill', 'Task', 'Event'] as const;
type QuickAddType = (typeof TYPE_OPTIONS)[number];

const REPEAT_OPTIONS = ['One-time', 'Monthly', 'Yearly'] as const;
type RepeatOption = (typeof REPEAT_OPTIONS)[number];

function defaultDateIso() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d.toISOString().slice(0, 10);
}

export default function QuickAddScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ type?: string }>();

  const initialType: QuickAddType =
    params.type === 'task' ? 'Task' : params.type === 'event' ? 'Event' : 'Bill';

  const [itemType, setItemType] = useState<QuickAddType>(initialType);
  const [title, setTitle] = useState('');
  const [amountText, setAmountText] = useState('');
  const [dueDate, setDueDate] = useState(defaultDateIso());
  const [repeat, setRepeat] = useState<RepeatOption>('One-time');
  const [shareHousehold, setShareHousehold] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!title.trim()) {
      Alert.alert('Title required', 'Please enter a title for this item.');
      return;
    }

    const cleanedAmount = amountText.replace(/[^0-9.]/g, '');
    const parsedAmount = cleanedAmount ? Number(cleanedAmount) : null;
    if (cleanedAmount && (parsedAmount === null || Number.isNaN(parsedAmount))) {
      Alert.alert('Invalid amount', 'Please enter a valid CAD dollar amount (e.g. 128.40).');
      return;
    }

    const trimmedDate = dueDate.trim();
    if (trimmedDate && !/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      Alert.alert('Date format', 'Please use YYYY-MM-DD format (e.g. 2026-12-18).');
      return;
    }

    setSaving(true);
    try {
      const apiType = itemType.toLowerCase();
      const created = await apiRequest<{ id: string }>('/obligations', {
        method: 'POST',
        body: JSON.stringify({
          type: apiType,
          title: title.trim(),
          category:
            apiType === 'bill'
              ? 'Utilities and telecom bills'
              : apiType === 'event'
                ? 'Appointments and events'
                : 'Other important administrative responsibilities',
          due_date: trimmedDate || null,
          amount: apiType === 'bill' ? parsedAmount : null,
        }),
      });

      if (shareHousehold && created?.id) {
        try {
          await shareObligation(created.id);
        } catch {
          // User may not have created a household yet
        }
      }

      queryClient.invalidateQueries({ queryKey: ['obligations'] });
      queryClient.invalidateQueries({ queryKey: ['calendar'] });
      router.back();
    } catch (err) {
      Alert.alert('Could not save', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <GlassBackground>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.container, { paddingTop: insets.top + 14, paddingBottom: Math.max(insets.bottom + 12, 24) }]}>
          {/* Contextual Header */}
          <View style={styles.header}>
            <Pressable
              onPress={() => router.back()}
              accessibilityLabel="Close quick add"
              style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.72 }]}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                tintColor={Palette.onBackground}
                size={16}
              />
            </Pressable>
            <Text style={styles.headerTitle}>Quick Add</Text>
            <View style={{ width: 44 }} />
          </View>

          <ScrollView
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            {/* Type Switcher */}
            <GlassSegment options={TYPE_OPTIONS} value={itemType} onChange={setItemType} />

            {/* Primary Details Card */}
            <GlassCard>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Title</Text>
                <TextInput
                  style={styles.input}
                  placeholder={
                    itemType === 'Bill'
                      ? 'e.g. Hydro One Monthly Bill'
                      : itemType === 'Event'
                        ? 'e.g. Dentist Checkup'
                        : 'e.g. Renew Ontario Health Card'
                  }
                  placeholderTextColor={Palette.outline}
                  value={title}
                  onChangeText={setTitle}
                />
              </View>

              <View style={styles.twoCol}>
                {itemType === 'Bill' ? (
                  <View style={[styles.fieldGroup, { flex: 1 }]}>
                    <Text style={styles.label}>Amount (CAD)</Text>
                    <TextInput
                      style={[styles.input, styles.tabular]}
                      placeholder="$0.00"
                      placeholderTextColor={Palette.outline}
                      keyboardType="decimal-pad"
                      value={amountText}
                      onChangeText={setAmountText}
                    />
                  </View>
                ) : null}
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.label}>{itemType === 'Event' ? 'Date' : 'Due date'}</Text>
                  <TextInput
                    style={[styles.input, styles.tabular]}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={Palette.outline}
                    value={dueDate}
                    onChangeText={setDueDate}
                  />
                </View>
              </View>
            </GlassCard>

            {/* Repeat & Visibility Card */}
            <GlassCard>
              <Text style={styles.cardTitle}>Repeat & Visibility</Text>
              <View style={styles.pillRow}>
                {REPEAT_OPTIONS.map((opt) => (
                  <GlassPill
                    key={opt}
                    label={opt}
                    active={repeat === opt}
                    onPress={() => setRepeat(opt)}
                  />
                ))}
              </View>

              <LuminousCard style={styles.shareCard}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.shareTitle}>Share with household</Text>
                  <Text style={styles.shareSub}>Visible to household members</Text>
                </View>
                <Switch
                  value={shareHousehold}
                  onValueChange={setShareHousehold}
                  trackColor={{ false: Palette.surfaceContainer, true: Palette.secondary }}
                  thumbColor={Palette.surfaceLowest}
                />
              </LuminousCard>
            </GlassCard>
          </ScrollView>

          {/* Sticky Bottom Save Bar */}
          <View style={styles.footer}>
            <PrimaryButton
              label="Cancel"
              variant="glass"
              onPress={() => router.back()}
              style={{ flex: 1 }}
            />
            <PrimaryButton
              label={`Save ${itemType}`}
              onPress={handleSave}
              loading={saving}
              style={{ flex: 2 }}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: Spacing.screenX },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.lg,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: Fonts.headline,
    fontSize: 18,
    color: Palette.onBackground,
  },
  scrollContent: {
    gap: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  fieldGroup: {
    gap: 6,
    marginBottom: 12,
  },
  label: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.secondaryContainer,
    letterSpacing: 0.1,
  },
  input: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: Radii.md,
    backgroundColor: Palette.surfaceLowest95,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.65)',
    fontFamily: Fonts.body,
    fontSize: 14.5,
    color: Palette.onSurface,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  twoCol: {
    flexDirection: 'row',
    gap: 12,
  },
  cardTitle: {
    fontFamily: Fonts.title,
    fontSize: 17,
    color: Palette.onBackground,
    marginBottom: 12,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  shareCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  shareTitle: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 15,
    color: Palette.onSurface,
  },
  shareSub: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Palette.onSecondaryContainer,
    marginTop: 2,
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: 12,
  },
});
