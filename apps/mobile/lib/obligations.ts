import { apiRequest } from './api';

export type ObligationType = 'task' | 'event' | 'bill' | 'renewal';
export type ObligationStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'paid'
  | 'handled'
  | 'dismissed'
  | 'cancelled';

export interface Obligation {
  id: string;
  type: ObligationType;
  category: string;
  title: string;
  description: string | null;
  status: ObligationStatus;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  due_date: string | null;
  is_overdue: boolean;
  days_until_due: number | null;
  amount: number | null;
  currency: string;
  provider_name: string | null;
  visibility?: 'private' | 'shared';
  start_at?: string | null;
  created_via: 'ai' | 'manual';
  sources?: {
    relationship: string;
    email_messages: {
      from_name: string | null;
      from_address: string;
      subject: string | null;
      received_at: string;
      gmail_permalink: string | null;
    } | null;
  }[];
}

export interface ObligationSummary {
  active_count: number;
  overdue_count: number;
  due_this_week: number;
  due_this_month_cad: number;
}

export interface ObligationListResponse {
  obligations: Obligation[];
  total: number;
  summary: ObligationSummary;
}

export interface CalendarItem {
  id: string;
  title: string;
  type: ObligationType;
  status: ObligationStatus | 'projected';
  date: string | null;
  kind: 'event' | 'deadline' | 'projected';
  is_projected?: boolean;
  start_at: string | null;
  is_overdue: boolean;
  amount: number | null;
  currency: string | null;
}

export const fetchObligations = (params?: {
  type?: ObligationType;
  view?: string;
  scope?: 'all' | 'mine' | 'shared';
}) => {
  const qs = new URLSearchParams();
  if (params?.type) qs.set('type', params.type);
  if (params?.view) qs.set('view', params.view);
  if (params?.scope) qs.set('scope', params.scope);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<ObligationListResponse>(`/obligations${suffix}`);
};

export const shareObligation = (id: string) =>
  apiRequest<Obligation>(`/obligations/${id}/share`, { method: 'POST' });

export const unshareObligation = (id: string) =>
  apiRequest<Obligation>(`/obligations/${id}/share`, { method: 'DELETE' });

export const fetchCalendarItems = (start: string, end: string) =>
  apiRequest<{ items: CalendarItem[]; total: number }>(
    `/obligations/calendar?start=${start}&end=${end}`
  );

export const updateObligationStatus = (id: string, status: ObligationStatus) =>
  apiRequest<Obligation>(`/obligations/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });

export const fetchObligationDetail = (id: string) => apiRequest<Obligation>(`/obligations/${id}`);

export function formatMoney(amount: number | null | undefined, currency = 'CAD'): string {
  if (amount === null || amount === undefined) return 'Amount TBD';
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(amount);
}

export function formatDueLabel(
  ob: Pick<Obligation, 'due_date' | 'days_until_due' | 'is_overdue'> & { type?: ObligationType }
): string {
  if (!ob.due_date) return 'No due date';
  const d = ob.days_until_due;
  if (d === null) return ob.due_date;
  if (ob.type === 'event') {
    if (d < 0) return `Ended ${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} ago (${ob.due_date})`;
    if (d === 0) return 'Today';
    if (d === 1) return 'Tomorrow';
    return `In ${d} days (${ob.due_date})`;
  }
  if (ob.is_overdue) return `Overdue by ${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'}`;
  if (d < 0) return `${ob.due_date}`;
  if (d === 0) return 'Due today';
  if (d === 1) return 'Due tomorrow';
  return `Due in ${d} days (${ob.due_date})`;
}
