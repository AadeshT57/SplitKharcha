export function statusTone(status: string): 'green' | 'gold' | 'red' | 'neutral' {
  if (status === 'ACTIVE') return 'green';
  if (status === 'PENDING_VERIFICATION') return 'gold';
  if (status === 'SUSPENDED' || status === 'DISABLED') return 'red';
  return 'neutral';
}
