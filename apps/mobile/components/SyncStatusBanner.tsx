import { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Palette, Radii } from '@/constants/theme';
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
      <ActivityIndicator size="small" color={Palette.ink} />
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
    paddingVertical: 10,
    borderRadius: Radii.md,
    backgroundColor: Palette.surfaceElevated,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
  },
  text: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: Palette.inkSecondary,
    letterSpacing: -0.1,
  },
});
