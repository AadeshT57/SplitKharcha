import type { BadgeTone } from '../../components/ui';

export function statusTone(status: string): BadgeTone {
  if (status === 'ACTIVE') return 'positive';
  if (status === 'PENDING_VERIFICATION') return 'warning';
  if (status === 'SUSPENDED' || status === 'DISABLED') return 'negative';
  return 'neutral';
}
