import { Check, CircleAlert, Info, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useSyncExternalStore } from 'react';

export type ToastTone = 'success' | 'error' | 'info' | 'warning';

type ToastAction = { label: string; onClick: () => void };
type ToastItem = { id: number; tone: ToastTone; text: string; leaving: boolean; action?: ToastAction };

const VISIBLE_MS = 4000;
const EXIT_MS = 320;

let seq = 0;
let items: ToastItem[] = [];
const timers = new Map<number, number>();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot() {
  return items;
}

function clearTimer(id: number) {
  const timer = timers.get(id);
  if (timer) window.clearTimeout(timer);
  timers.delete(id);
}

// eslint-disable-next-line react-refresh/only-export-components
export function dismissToast(id: number) {
  const current = items.find((item) => item.id === id);
  if (!current || current.leaving) return;
  clearTimer(id);
  items = items.map((item) => (item.id === id ? { ...item, leaving: true } : item));
  emit();
  window.setTimeout(() => {
    if (!items.some((item) => item.id === id)) return;
    items = items.filter((item) => item.id !== id);
    emit();
  }, EXIT_MS);
}

function push(tone: ToastTone, text: string, action?: ToastAction) {
  const id = ++seq;
  items = [...items, { id, tone, text, leaving: false, ...(action ? { action } : {}) }];
  timers.set(
    id,
    window.setTimeout(() => dismissToast(id), VISIBLE_MS),
  );
  emit();
  return id;
}

// eslint-disable-next-line react-refresh/only-export-components
export const toast = {
  success: (text: string, action?: ToastAction) => push('success', text, action),
  error: (text: string, action?: ToastAction) => push('error', text, action),
  info: (text: string, action?: ToastAction) => push('info', text, action),
  warning: (text: string, action?: ToastAction) => push('warning', text, action),
};

const ICONS: Record<ToastTone, LucideIcon> = {
  success: Check,
  error: X,
  info: Info,
  warning: CircleAlert,
};

export function Toaster() {
  const toasts = useSyncExternalStore(subscribe, snapshot, snapshot);
  const ref = useRef<HTMLDivElement>(null);
  const popover = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

  useEffect(() => {
    const el = ref.current;
    if (!el || !popover) return;
    if (toasts.length > 0) {
      if (!el.matches(':popover-open')) el.showPopover();
    } else if (el.matches(':popover-open')) {
      el.hidePopover();
    }
  }, [popover, toasts]);

  return (
    <div ref={ref} className="toaster" {...(popover ? { popover: 'manual' as const } : {})}>
      {toasts.map((item) => {
        const Icon = ICONS[item.tone];
        return (
          <div key={item.id} className={`toast toast--${item.tone}${item.leaving ? ' toast--leaving' : ''}`} role={item.tone === 'error' ? 'alert' : 'status'}>
            <span className="toast__icon" aria-hidden="true">
              <Icon size={16} />
            </span>
            <p className="toast__text">{item.text}</p>
            {item.action && (
              <button
                type="button"
                className="toast__action"
                onClick={() => {
                  item.action?.onClick();
                  dismissToast(item.id);
                }}
              >
                {item.action.label}
              </button>
            )}
            <button type="button" className="toast__close" aria-label="Dismiss" onClick={() => dismissToast(item.id)}>
              <X size={22} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
