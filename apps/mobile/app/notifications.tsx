import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton, GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';
import { Palette, Spacing } from '@/constants/theme';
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
            tintColor={Palette.ink}
            refreshing={notifQuery.isRefetching}
            onRefresh={() => queryClient.invalidateQueries({ queryKey: ['notifications'] })}
          />
        }>
        <View style={styles.topBar}>
          <BackButton onPress={() => router.back()} />
          {unreadCount > 0 ? (
            <GlassPill label="Mark All Read" onPress={handleMarkAllRead} />
          ) : null}
        </View>

        <View>
          <Text style={styles.eyebrow}>Reminders & Alerts</Text>
          <Text style={styles.heading}>Notifications</Text>
        </View>

        <GlassCard>
          {items.length === 0 ? (
            <View style={styles.emptyBox}>
              <View style={[styles.iconBadge, { backgroundColor: Palette.sageSoft }]}>
                <SymbolView
                  name={{ ios: 'bell.slash', android: 'notifications_off', web: 'notifications_off' }}
                  tintColor={Palette.sage}
                  size={16}
                />
              </View>
              <Text style={styles.emptyTitle}>All quiet for now</Text>
              <Text style={styles.emptyText}>
                Upcoming bill due dates, appointments, and overdue reminders will appear here
                automatically based on your schedule preferences.
              </Text>
            </View>
          ) : (
            items.map((item, idx) => {
              const unread = !item.read_at;
              const isOverdue = item.type === 'overdue_task' || item.body.startsWith('Overdue');
              return (
                <Pressable
                  key={item.id}
                  onPress={() => handleOpen(item)}
                  style={({ pressed }) => [
                    styles.row,
                    idx === 0 && styles.rowFirst,
                    pressed && { opacity: 0.65 },
                  ]}>
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor: !unread
                          ? 'transparent'
                          : isOverdue
                            ? Palette.crimson
                            : Palette.ink,
                      },
                    ]}
                  />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.title, !unread && styles.titleRead]} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.body} numberOfLines={2}>
                      {item.body}
                    </Text>
                    {item.sent_at ? (
                      <Text style={styles.time}>{formatSentAt(item.sent_at)}</Text>
                    ) : null}
                  </View>
                  {item.obligation_id ? (
                    <SymbolView
                      name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                      tintColor={Palette.inkFaint}
                      size={12}
                    />
                  ) : null}
                </Pressable>
              );
            })
          )}
        </GlassCard>
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: Spacing.screenX, gap: Spacing.sectionGap },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { fontSize: 13, fontWeight: '600', color: Palette.inkMuted, marginBottom: 2 },
  heading: { fontSize: 30, fontWeight: '700', color: Palette.ink, letterSpacing: -0.7 },
  emptyBox: { alignItems: 'center', paddingVertical: 18, gap: 8 },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: Palette.ink },
  emptyText: { fontSize: 13.5, color: Palette.inkMuted, textAlign: 'center', lineHeight: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 13,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.hairline,
  },
  rowFirst: { borderTopWidth: 0, paddingTop: 4 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  title: { fontSize: 15, fontWeight: '700', color: Palette.ink, letterSpacing: -0.2 },
  titleRead: { fontWeight: '600', color: Palette.inkSecondary },
  body: { fontSize: 13, color: Palette.inkMuted, lineHeight: 18 },
  time: { fontSize: 11.5, color: Palette.inkFaint, marginTop: 1 },
});
