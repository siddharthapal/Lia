import { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Fonts, Palette, Radii } from '@/constants/theme';
import { apiRequest } from '@/lib/api';

interface QueueStatus {
  queued_count: number;
  processing_count: number;
  pending_total: number;
  is_running: boolean;
}

export function SyncStatusBanner() {
  const queryClient = useQueryClient();
  const prevPendingRef = useRef<number>(0);

  const queueQuery = useQuery({
    queryKey: ['queue-status'],
    queryFn: () => apiRequest<QueueStatus>('/intelligence/queue-status'),
    retry: false,
    refetchInterval: (query) => (query.state.data?.is_running ? 4000 : 30000),
  });

  const pending = queueQuery.data?.pending_total ?? 0;

  useEffect(() => {
    if (prevPendingRef.current > 0 && pending < prevPendingRef.current) {
      queryClient.invalidateQueries({ queryKey: ['obligations'] });
      queryClient.invalidateQueries({ queryKey: ['calendar'] });
      queryClient.invalidateQueries({ queryKey: ['review-queue'] });
    }
    prevPendingRef.current = pending;
  }, [pending, queryClient]);

  if (!queueQuery.data?.is_running) return null;

  return (
    <View style={styles.banner}>
      <ActivityIndicator size="small" color={Palette.secondaryContainer} />
      <Text style={styles.text}>
        Syncing inbox ({pending} remaining) · updates automatically
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: Radii.md,
    backgroundColor: Palette.glassShell,
    borderWidth: 1,
    borderColor: Palette.glassBorder,
  },
  text: {
    flex: 1,
    fontFamily: Fonts.bodySemiBold,
    fontSize: 12.5,
    color: Palette.secondaryContainer,
  },
});
