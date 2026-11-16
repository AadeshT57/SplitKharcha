import { toast } from './toast';

const pending = new Map<string, number>();

/** Runs `action` after a few seconds. Undo on the toast cancels it. */
export function undoable(key: string, message: string, action: () => void) {
  const existing = pending.get(key);
  if (existing) window.clearTimeout(existing);
  const timer = window.setTimeout(() => {
    pending.delete(key);
    action();
  }, 4000);
  pending.set(key, timer);
  toast.warning(message, {
    label: 'Undo',
    onClick: () => {
      const current = pending.get(key);
      if (current) window.clearTimeout(current);
      pending.delete(key);
      toast.success('Cancelled.');
    },
  });
}
