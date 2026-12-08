import { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';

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
    // Whenever background items finish (pending count drops), auto-refresh live views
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
      <ActivityIndicator size="small" color="#0284C7" />
      <Text style={styles.text}>
        Updating from your inbox ({pending} left) — refreshes automatically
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
    borderRadius: 14,
    backgroundColor: 'rgba(14, 165, 233, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(2, 132, 199, 0.28)',
  },
  text: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#0369A1',
  },
});
