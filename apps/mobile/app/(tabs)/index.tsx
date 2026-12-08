import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SymbolView } from 'expo-symbols';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground, GlassCard, GlassPill } from '@/components/ui/Glass';
import { apiRequest, getApiHealth } from '@/lib/api';
import { useUIStore } from '@/store/uiStore';

interface ReviewItem {
  id: string;
  extraction_type: string;
  category: string;
  confidence_score: number;
  extracted_payload: {
    title?: string;
    due_date?: string | null;
    amount?: number | null;
    currency?: string;
    provider_name?: string | null;
  };
}

interface ImportantEmail {
  id: string;
  status: string;
  ai_summary: string | null;
  detected_category: string | null;
  email_messages: {
    from_name: string | null;
    from_address: string;
    subject: string | null;
  };
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { selectedMemberId, setSelectedMemberId } = useUIStore();

  const healthQuery = useQuery({
    queryKey: ['api-health'],
    queryFn: getApiHealth,
  });

  const reviewQuery = useQuery({
    queryKey: ['review-queue'],
    queryFn: () => apiRequest<{ items: ReviewItem[]; total: number }>('/review-queue'),
    retry: false,
  });

  const emailsQuery = useQuery({
    queryKey: ['important-emails'],
    queryFn: () => apiRequest<{ emails: ImportantEmail[]; total: number }>('/emails?limit=5'),
    retry: false,
  });

  const isOnline = healthQuery.data?.status === 'ok';
  const reviewItems = reviewQuery.data?.items ?? [];
  const recentEmails = emailsQuery.data?.emails ?? [];

  async function handleReviewAction(id: string, action: 'confirm' | 'dismiss') {
    try {
      await apiRequest(`/extractions/${id}/${action}`, { method: 'POST' });
      queryClient.invalidateQueries({ queryKey: ['review-queue'] });
      queryClient.invalidateQueries({ queryKey: ['important-emails'] });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Action failed');
    }
  }

  return (
    <GlassBackground>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 14, paddingBottom: 110 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.kicker}>HOUSEHOLD COMMAND CENTER</Text>
            <Text style={styles.heading}>LifeAdmin</Text>
          </View>
          <GlassPill
            label={
              healthQuery.isLoading
                ? 'Connecting...'
                : isOnline
                  ? 'API Live'
                  : 'API Offline'
            }
            dotColor={healthQuery.isLoading ? '#D97706' : isOnline ? '#059669' : '#DC2626'}
          />
        </View>

        <View style={styles.filterRow}>
          <GlassPill
            label="All Household"
            active={selectedMemberId === null}
            onPress={() => setSelectedMemberId(null)}
          />
          <GlassPill
            label="My Items"
            active={selectedMemberId === 'me'}
            onPress={() => setSelectedMemberId('me')}
          />
          <GlassPill
            label="Shared"
            active={selectedMemberId === 'shared'}
            onPress={() => setSelectedMemberId('shared')}
          />
        </View>

        <GlassCard style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <View style={styles.statBox}>
              <Text style={styles.statValue}>{recentEmails.length}</Text>
              <Text style={styles.statLabel}>Discovered</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.statBox}>
              <Text style={[styles.statValue, reviewItems.length > 0 && { color: '#DB2777' }]}>
                {reviewItems.length}
              </Text>
              <Text style={styles.statLabel}>Needs Review</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.statBox}>
              <Text style={[styles.statValue, { color: '#059669' }]}>$0</Text>
              <Text style={styles.statLabel}>Bills (CAD)</Text>
            </View>
          </View>
        </GlassCard>

        {/* Live Needs Review Section */}
        <GlassCard accentColor="#DB2777">
          <View style={styles.sectionHeader}>
            <View style={[styles.iconBadge, { backgroundColor: '#DB277718' }]}>
              <SymbolView
                name={{ ios: 'sparkles', android: 'circle', web: 'circle' }}
                tintColor="#DB2777"
                size={18}
              />
            </View>
            <Text style={styles.cardTitle}>Needs Review ({reviewItems.length})</Text>
          </View>
          {reviewItems.length === 0 ? (
            <Text style={styles.emptyText}>No AI extractions waiting for your confirmation.</Text>
          ) : (
            reviewItems.map((item) => (
              <View key={item.id} style={styles.itemRow}>
                <Text style={styles.itemTitle}>
                  {item.extracted_payload.title || 'Untitled item'}
                </Text>
                <Text style={styles.itemMeta}>
                  {item.extraction_type.toUpperCase()} • {item.category}
                  {item.extracted_payload.due_date ? ` • Due ${item.extracted_payload.due_date}` : ''}
                  {item.extracted_payload.amount != null
                    ? ` • $${item.extracted_payload.amount} ${item.extracted_payload.currency || 'CAD'}`
                    : ''}
                  {` • ${Math.round(item.confidence_score * 100)}% conf`}
                </Text>
                <View style={styles.actionRow}>
                  <GlassPill
                    label="Confirm"
                    dotColor="#059669"
                    onPress={() => handleReviewAction(item.id, 'confirm')}
                  />
                  <GlassPill
                    label="Dismiss"
                    dotColor="#DC2626"
                    onPress={() => handleReviewAction(item.id, 'dismiss')}
                  />
                </View>
              </View>
            ))
          )}
        </GlassCard>

        {/* Live Recently Discovered Section */}
        <GlassCard accentColor="#2563EB">
          <View style={styles.sectionHeader}>
            <View style={[styles.iconBadge, { backgroundColor: '#2563EB18' }]}>
              <SymbolView
                name={{ ios: 'envelope.badge', android: 'circle', web: 'circle' }}
                tintColor="#2563EB"
                size={18}
              />
            </View>
            <Text style={styles.cardTitle}>Recently Discovered ({recentEmails.length})</Text>
          </View>
          {recentEmails.length === 0 ? (
            <Text style={styles.emptyText}>
              Run Sync Now → Run AI Extract in Settings → Gmail & Senders to process approved emails.
            </Text>
          ) : (
            recentEmails.map((em) => (
              <View key={em.id} style={styles.itemRow}>
                <Text style={styles.itemTitle}>
                  {em.email_messages?.subject || '(No subject)'}
                </Text>
                <Text style={styles.itemMeta}>
                  {em.email_messages?.from_name || em.email_messages?.from_address}
                  {em.detected_category ? ` • ${em.detected_category}` : ''}
                </Text>
                {em.ai_summary ? <Text style={styles.summaryText}>{em.ai_summary}</Text> : null}
              </View>
            ))
          )}
        </GlassCard>

        {/* Remaining Obligation Sections (Live Obligations API in Sprint 4) */}
        {[
          {
            title: 'Upcoming Events',
            empty: 'Scheduled appointments & school events populate in Sprint 4.',
            icon: 'calendar.badge.clock' as const,
            accent: '#0284C7',
          },
          {
            title: 'Tasks & Actions',
            empty: 'Actionable household tasks populate in Sprint 4.',
            icon: 'checklist' as const,
            accent: '#7C3AED',
          },
          {
            title: 'Bills & Renewals',
            empty: 'Unpaid bills & recurring renewals populate in Sprint 4.',
            icon: 'dollarsign.circle' as const,
            accent: '#059669',
          },
        ].map((section) => (
          <GlassCard key={section.title} accentColor={section.accent}>
            <View style={styles.sectionHeader}>
              <View style={[styles.iconBadge, { backgroundColor: `${section.accent}18` }]}>
                <SymbolView
                  name={{ ios: section.icon, android: 'circle', web: 'circle' }}
                  tintColor={section.accent}
                  size={18}
                />
              </View>
              <Text style={styles.cardTitle}>{section.title}</Text>
            </View>
            <Text style={styles.emptyText}>{section.empty}</Text>
          </GlassCard>
        ))}
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 18, gap: 14 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  kicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: '#0284C7',
    marginBottom: 2,
  },
  heading: {
    fontSize: 30,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.5,
  },
  filterRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  summaryCard: { marginTop: 2 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statBox: { flex: 1, alignItems: 'center', gap: 3 },
  statValue: { fontSize: 22, fontWeight: '800', color: '#0F172A' },
  statLabel: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  divider: { width: 1, height: 30, backgroundColor: 'rgba(148, 163, 184, 0.30)' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
    paddingLeft: 6,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  emptyText: { fontSize: 14, lineHeight: 20, color: '#475569', paddingLeft: 6 },
  itemRow: {
    paddingLeft: 6,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.22)',
    gap: 4,
  },
  itemTitle: { fontSize: 14, fontWeight: '700', color: '#0F172A' },
  itemMeta: { fontSize: 12, color: '#64748B' },
  summaryText: { fontSize: 13, color: '#334155', lineHeight: 18, marginTop: 2 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
});
