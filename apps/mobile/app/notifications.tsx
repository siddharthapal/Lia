import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BackButton,
  GlassBackground,
  GlassCard,
  GlassPill,
  LuminousCard,
  PrimaryButton,
} from '@/components/ui/Glass';
import { Fonts, Palette, Spacing } from '@/constants/theme';
import { apiRequest } from '@/lib/api';

interface NotificationItem {
  id: string;
  obligation_id: string | null;
  type: string;
  title: string;
  body: string;
  deep_link: string | null;
  sent_at: string | null;
  read_at: string | null;
}

interface NotificationsResponse {
  notifications: NotificationItem[];
  unread_count: number;
  total: number;
}

function formatSentAt(iso: string | null) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-CA', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiRequest<NotificationsResponse>('/notifications'),
    retry: false,
  });

  const items = notifQuery.data?.notifications ?? [];
  const unreadCount = notifQuery.data?.unread_count ?? 0;

  async function handleOpen(item: NotificationItem) {
    try {
      if (!item.read_at) {
        await apiRequest(`/notifications/${item.id}/read`, { method: 'PATCH' });
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
      }
      if (item.obligation_id) {
        router.push(`/obligation/${item.obligation_id}`);
      }
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not open notification');
    }
  }

  async function handleMarkAllRead() {
    try {
      await apiRequest('/notifications/read-all', { method: 'POST' });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not update');
    }
  }

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 14, paddingBottom: 48 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            tintColor={Palette.onBackground}
            refreshing={notifQuery.isRefetching}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['notifications'] })}
          />
        }>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          {unreadCount > 0 ? (
            <GlassPill label="Mark All Read" tone="ice" onPress={handleMarkAllRead} />
          ) : null}
        </View>

        <View>
          <Text style={styles.eyebrow}>Reminders & Alerts</Text>
          <Text style={styles.heading}>Notifications</Text>
        </View>

        <GlassCard>
          {items.length === 0 ? (
            <View style={styles.emptyBox}>
              <View style={styles.emptyIconCircle}>
                <SymbolView
                  name={{ ios: 'bell.slash.fill', android: 'notifications_off', web: 'notifications_off' }}
                  tintColor={Palette.onSecondary}
                  size={24}
                />
              </View>
              <Text style={styles.emptyTitle}>All quiet for now</Text>
              <Text style={styles.emptyText}>
                Upcoming bill due dates, appointments, and overdue reminders will appear here
                automatically based on your schedule preferences.
              </Text>
              <PrimaryButton
                label="Configure alert timing"
                onPress={() => router.push('/(tabs)/settings')}
                style={{ marginTop: 6, paddingHorizontal: 24 }}
              />
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {items.map((item) => {
                const unread = !item.read_at;
                const isOverdue = item.type === 'overdue_task' || item.body.startsWith('Overdue');
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => handleOpen(item)}
                    style={({ pressed }) => pressed && { opacity: 0.82 }}>
                    <LuminousCard
                      tone={isOverdue ? 'error' : 'ice'}
                      style={[styles.row, !unread && { opacity: 0.78 }]}>
                      <View
                        style={[
                          styles.dot,
                          {
                            backgroundColor: !unread
                              ? 'transparent'
                              : isOverdue
                                ? Palette.error
                                : Palette.secondary,
                          },
                        ]}
                      />
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={styles.title} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text
                          style={[styles.body, isOverdue && { color: Palette.error }]}
                          numberOfLines={2}>
                          {item.body}
                        </Text>
                        {item.sent_at ? (
                          <Text style={styles.time}>{formatSentAt(item.sent_at)}</Text>
                        ) : null}
                      </View>
                      {item.obligation_id ? (
                        <SymbolView
                          name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                          tintColor={isOverdue ? Palette.error : Palette.secondary}
                          size={13}
                        />
                      ) : null}
                    </LuminousCard>
                  </Pressable>
                );
              })}
            </View>
          )}
        </GlassCard>
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.lg },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: {
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12,
    color: Palette.secondaryContainer,
  },
  heading: {
    fontFamily: Fonts.display,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.3,
    color: Palette.onBackground,
    marginTop: 2,
  },
  emptyBox: { alignItems: 'center', paddingVertical: 16, gap: 10 },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Palette.secondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontFamily: Fonts.title, fontSize: 18, color: Palette.onBackground },
  emptyText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Palette.secondaryContainer,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 300,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  title: { fontFamily: Fonts.bodySemiBold, fontSize: 15, color: Palette.onSurface },
  body: { fontFamily: Fonts.body, fontSize: 13, color: Palette.onSecondaryContainer, lineHeight: 18 },
  time: { fontFamily: Fonts.body, fontSize: 11.5, color: Palette.outline, marginTop: 1 },
});
