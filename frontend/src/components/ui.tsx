import { ChevronLeft, ChevronRight, Eye, EyeOff, X, type LucideIcon } from 'lucide-react';
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { useCurrency } from '../lib/currency';
import { categoryColor, categoryShade } from '../lib/categories';
import { cx } from '../lib/cx';
import { formatMoney, titleCase } from '../lib/format';
import { toast } from '../lib/toast';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  variant = 'primary',
  loading = false,
  block = false,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; loading?: boolean; block?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx('btn', `btn--${variant}`, block && 'btn--block', className)}
    >
      {loading && <Spinner small />}
      {children}
    </button>
  );
}

export function Skeleton({ rows = 4, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div className="skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="skeleton__row" />
      ))}
    </div>
  );
}

export function Spinner({ small = false, label }: { small?: boolean; label?: string }) {
  return (
    <span role={label ? 'status' : undefined} className={cx('spinner', small && 'spinner--small')}>
      <span aria-hidden="true" className="spinner__circle" />
      {label && <span className="spinner__label">{label}</span>}
    </span>
  );
}

const SLOW_LOAD_MS = 3000;

export function FullPageSpinner() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="full-page-spinner">
      <Spinner label="Loading…" />
      <p className="full-page-spinner__note" aria-live="polite">
        {slow ? 'Waking up the server. This can take up to a minute on the first visit.' : ''}
      </p>
    </div>
  );
}

type FieldProps = { label: string; error?: string | undefined; hint?: string; children: (ids: { id: string; describedBy?: string }) => ReactNode };

export function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      {children({ id, ...(describedBy ? { describedBy } : {}) })}
      {hint && !error && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="field__error">
          {error}
        </p>
      )}
    </div>
  );
}

function clearSearch(input: HTMLInputElement) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, '');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, type, value, ...props }, ref) {
  if (type === 'search') {
    const filled = typeof value === 'string' && value.length > 0;
    return (
      <div className="search-control">
        <input ref={ref} type="search" value={value} {...props} className={cx('control', filled && 'control--clearable', className)} />
        {filled && (
          <button
            type="button"
            className="search-control__clear"
            aria-label="Clear search"
            onClick={(event) => {
              const input = event.currentTarget.parentElement?.querySelector('input');
              if (input instanceof HTMLInputElement) clearSearch(input);
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }
  return <input ref={ref} type={type} value={value} {...props} className={cx('control', className)} />;
});

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx('control', className)} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx('control', className)} />;
}

/** Leading icon for a field; it sits after the input in the DOM so it can react to the input's focus. */
function FieldIcon({ icon: Icon }: { icon: LucideIcon | undefined }) {
  return Icon ? <Icon size={16} aria-hidden="true" className="field-icon" /> : null;
}

export function TextField({
  label,
  error,
  hint,
  ref,
  icon,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | undefined; hint?: string; ref?: Ref<HTMLInputElement>; icon?: LucideIcon }) {
  return (
    <Field label={label} error={error} {...(hint ? { hint } : {})}>
      {({ id, describedBy }) => {
        const input = <Input ref={ref} id={id} aria-describedby={describedBy} aria-invalid={error ? true : undefined} className={cx(icon && 'control--icon', className)} {...props} />;
        return icon ? (
          <div className="icon-control">
            {input}
            <FieldIcon icon={icon} />
          </div>
        ) : (
          input
        );
      }}
    </Field>
  );
}

export function PasswordField({
  label,
  error,
  hint,
  icon,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string; error?: string | undefined; hint?: string; icon?: LucideIcon }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <Field label={label} error={error} {...(hint ? { hint } : {})}>
      {({ id, describedBy }) => (
        <div className={cx('password-control', icon && 'icon-control')}>
          <Input
            id={id}
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            className={cx(icon && 'control--icon', className)}
            {...props}
            type={visible ? 'text' : 'password'}
          />
          <FieldIcon icon={icon} />
          <button
            type="button"
            className="password-control__toggle"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-controls={id}
            aria-pressed={visible}
          >
            <Icon size={18} aria-hidden="true" />
          </button>
        </div>
      )}
    </Field>
  );
}

export function Card({ children, className, as: Tag = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' }) {
  return <Tag className={cx('card', className)}>{children}</Tag>;
}

export function Alert({ tone = 'error', children }: { tone?: 'error' | 'success' | 'info' | 'warning'; children: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`alert alert--${tone}`}>
      {children}
    </div>
  );
}

export type BadgeTone = 'neutral' | 'positive' | 'negative' | 'warning' | 'primary' | 'accent';

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: BadgeTone }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

export function CategoryBadge({ category }: { category: string }) {
  return (
    <span className="badge badge--category" style={{ '--cat': categoryColor(category), '--cat-shade': categoryShade(category) } as CSSProperties}>
      {titleCase(category)}
    </span>
  );
}

/** Amount in minor units. `signed` colours it: positive (owed to you) green, negative (you owe) red. */
export function Money({
  paise,
  signed = false,
  tone,
  large = false,
  currency,
}: {
  paise: number;
  signed?: boolean;
  tone?: 'positive' | 'negative';
  large?: boolean;
  currency?: string;
}) {
  const contextCurrency = useCurrency();
  const resolved = paise === 0 ? undefined : (tone ?? (signed ? (paise > 0 ? 'positive' : 'negative') : undefined));
  return (
    <span className={cx('money', resolved && `money--${resolved}`, large && 'money--large')}>
      {formatMoney(paise, { signed, currency: currency ?? contextCurrency })}
    </span>
  );
}

export function MenuMark({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="menu-mark" aria-hidden="true">
      <Icon size={20} />
    </span>
  );
}

export function PageHeader({ title, description, actions, icon: Icon }: { title: string; description?: ReactNode; actions?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="page-header">
      <div className={Icon ? 'page-header__lead' : undefined}>
        {Icon && <MenuMark icon={Icon} />}
        <div>
          <h1 className="page-title">{title}</h1>
          {description && <p className="page-description">{description}</p>}
        </div>
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, subtitle }: { children: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="section-head">
      <h2 className="section-title">{children}</h2>
      {subtitle && <p className="section-subtitle">{subtitle}</p>}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <p className="empty-state__title">{title}</p>
      {description && <p className="empty-state__description">{description}</p>}
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Alert>
      <div className="row-between">
        <span>{message}</span>
        {onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    </Alert>
  );
}

export function Modal({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={cx('modal', wide && 'modal--wide')}
    >
      {open && (
        <div className="modal__body">
          <div className="modal__header">
            <h2 id={titleId} className="modal__title">
              {title}
            </h2>
            <button type="button" onClick={onClose} className="modal__close" aria-label="Close dialog">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  loading = false,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (error) toast.error(error);
  }, [error]);

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="stack">
        <div className="confirm__message">{message}</div>
        <div className="actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function PaginationControls({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="pagination">
      <Button variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        <ChevronLeft size={16} aria-hidden="true" />
        Previous
      </Button>
      <span className="muted">
        Page {page} of {totalPages}
      </span>
      <Button variant="secondary" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Next
        <ChevronRight size={16} aria-hidden="true" />
      </Button>
    </nav>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card as="div" className="card--compact">
      <p className="stat-card__label">{label}</p>
      <p className="stat-card__value">{value}</p>
      {hint && <p className="stat-card__hint">{hint}</p>}
    </Card>
  );
}

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; icon?: LucideIcon }>;
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="tabs-wrap">
      <div role="tablist" aria-label="Sections" className="tabs" style={{ '--tab-cols': Math.min(tabs.length, 3) } as CSSProperties}>
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} role="tab" type="button" aria-selected={active === id} onClick={() => onChange(id)} className="tab">
            {Icon && <Icon size={16} aria-hidden="true" />}
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
