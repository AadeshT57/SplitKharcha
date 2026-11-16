import { Bell, Download, KeyRound, Lock, Mail, Palette, ShieldAlert, ShieldCheck, Trash2, UserRound, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { NavLink, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Button, Card, Modal, PageHeader, Spinner, TextField } from '../../components/ui';
import { ApiError, api, apiUrl, errorMessage } from '../../lib/api';
import { toast } from '../../lib/toast';
import { formatDate, titleCase } from '../../lib/format';
import type { CurrentUser, Preferences } from '../../lib/types';
import { useApi } from '../../lib/useApi';
import { ThemePicker } from '../../components/ThemePicker';
import { TwoStepCard } from '../../components/TwoStepCard';
import { SessionsPage } from './SessionsPage';

const TABS = ['security', 'notifications', 'appearance', 'privacy'] as const;
type Tab = (typeof TABS)[number] | 'profile';

export function ProfilePage() {
  const { user, refresh } = useAuth();
  const location = useLocation();
  const asked = useRef(false);
  const prefsQuery = useApi<{ preferences: Preferences }>('/account/preferences');

  useEffect(() => {
    if (!asked.current && user && !user.createdAt) {
      asked.current = true;
      void refresh();
    }
  }, [user, refresh]);

  useEffect(() => {
    document.querySelector('.account-tabs__tab.active')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [location.pathname]);

  if (!user) return null;
  const base = user.role === 'ADMIN' ? '/admin/profile' : '/app/profile';
  const slug = location.pathname === base ? '' : location.pathname.startsWith(`${base}/`) ? location.pathname.slice(base.length + 1) : '';
  if (slug && !TABS.includes(slug as (typeof TABS)[number])) return <Navigate to={base} replace />;
  const section: Tab = (slug || 'profile') as Tab;
  const prefs = prefsQuery.data?.preferences;

  return (
    <>
      <div className="account-hero">
        <span className="menu-mark" aria-hidden="true">
          <UserRound size={20} />
        </span>
        <PageHeader title="Account & settings" description="Manage your profile, security, notifications, appearance and privacy." />
      </div>
      <nav className="account-tabs" aria-label="Account">
        <TabLink to={base} end icon={UserRound} label="Profile" />
        <TabLink to={`${base}/security`} icon={Lock} label="Security" />
        <TabLink to={`${base}/notifications`} icon={Bell} label="Notifications" />
        <TabLink to={`${base}/appearance`} icon={Palette} label="Appearance" />
        <TabLink to={`${base}/privacy`} icon={ShieldCheck} label="Privacy" />
      </nav>
      {section === 'profile' && <ProfileTab user={user} prefs={prefs} loading={prefsQuery.loading} refresh={refresh} reloadPrefs={prefsQuery.reload} />}
      {section === 'security' && <SecurityTab prefs={prefs} loading={prefsQuery.loading} reloadPrefs={prefsQuery.reload} />}
      {section === 'notifications' && <NotificationsTab prefs={prefs} loading={prefsQuery.loading} onSaved={prefsQuery.reload} />}
      {section === 'appearance' && <AppearanceTab />}
      {section === 'privacy' && <PrivacyTab hasPassword={prefs?.hasPassword ?? true} loading={prefsQuery.loading && !prefs} />}
    </>
  );
}

function TabLink({ to, end, icon: Icon, label }: { to: string; end?: boolean; icon: LucideIcon; label: string }) {
  return (
    <NavLink to={to} end={end} className="account-tabs__tab">
      <Icon size={16} aria-hidden="true" />
      {label}
    </NavLink>
  );
}

function CardHeading({ icon: Icon, children, subtitle, danger = false }: { icon: LucideIcon; children: ReactNode; subtitle?: ReactNode; danger?: boolean }) {
  return (
    <div className="section-head">
      <h2 className={`section-title account-card__title${danger ? ' account-card__title--danger' : ''}`}>
        <span className={`account-card__icon${danger ? ' account-card__icon--danger' : ''}`} aria-hidden="true">
          <Icon size={16} />
        </span>
        {children}
      </h2>
      {subtitle && <p className="section-subtitle">{subtitle}</p>}
    </div>
  );
}

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

function ProfileTab({
  user,
  prefs,
  loading,
  refresh,
  reloadPrefs,
}: {
  user: CurrentUser;
  prefs: Preferences | undefined;
  loading: boolean;
  refresh: () => Promise<void>;
  reloadPrefs: () => void;
}) {
  const [name, setName] = useState(user.name);
  const [upiId, setUpiId] = useState(prefs?.upiId ?? '');
  const [upiReady, setUpiReady] = useState(Boolean(prefs));
  const [saving, setSaving] = useState(false);
  const isCustomer = user.role === 'CUSTOMER';

  useEffect(() => {
    if (prefs && !upiReady) {
      setUpiId(prefs.upiId ?? '');
      setUpiReady(true);
    }
  }, [prefs, upiReady]);

  const nameDirty = name.trim() !== user.name;
  const upiDirty = isCustomer && upiReady && upiId.trim() !== (prefs?.upiId ?? '');

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (nameDirty) {
        await api('/account/profile', { method: 'PATCH', body: { name: name.trim() } });
        await refresh();
      }
      if (upiDirty) await api('/account/preferences', { method: 'PATCH', body: { upiId: upiId.trim() } });
      if (upiDirty) reloadPrefs();
      toast.success('Profile saved.');
    } catch (err) {
      toast.error(err instanceof ApiError ? (err.fieldErrors()['upiId'] ?? err.message) : errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeading icon={UserRound} subtitle="Only you can see this. Your name appears on bills and when friends settle up with you.">
        Personal details
      </CardHeading>
      <div className="account-identity">
        <span className="account-identity__avatar" aria-hidden="true">
          {initials(user.name)}
        </span>
        <div>
          <p className="account-identity__email">
            <Mail size={14} aria-hidden="true" />
            <span className="break-all">{user.email}</span>
          </p>
          <p className="account-identity__meta">
            {user.emailVerified ? <Badge tone="positive">Email verified</Badge> : <Badge tone="warning">Email not verified</Badge>}
            <span>{titleCase(user.role)}</span>
            {user.createdAt && (
              <span>
                Member since <time dateTime={user.createdAt}>{formatDate(user.createdAt)}</time>
              </span>
            )}
          </p>
        </div>
      </div>
      <form onSubmit={save} className="stack" noValidate>
        <TextField label="Name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        {isCustomer &&
          (loading && !prefs ? (
            <Spinner label="Loading preferences…" />
          ) : (
            <TextField
              label="UPI ID (optional)"
              placeholder="yourname@okbank"
              maxLength={100}
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              hint="Shown only to group members who owe you in INR groups, so they can pay with one tap."
            />
          ))}
        <div className="actions">
          <Button type="submit" loading={saving} disabled={!name.trim() || (!nameDirty && !upiDirty)}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}

function SecurityTab({ prefs, loading, reloadPrefs }: { prefs: Preferences | undefined; loading: boolean; reloadPrefs: () => void }) {
  if (loading && !prefs) return <Spinner label="Loading security…" />;
  const hasPassword = prefs?.hasPassword ?? true;
  return (
    <div className="stack-lg">
      <Card>
        <CardHeading icon={KeyRound}>Sign-in methods</CardHeading>
        <div className="account-methods">
          <div className="row-between">
            <span className="row text-sm">
              <KeyRound size={16} aria-hidden="true" /> Email and password
            </span>
            {hasPassword ? <Badge tone="positive">Active</Badge> : <Badge>Not set</Badge>}
          </div>
          <div className="row-between">
            <span className="row text-sm">
              <Mail size={16} aria-hidden="true" /> Google
            </span>
            {prefs?.googleLinked ? <Badge tone="positive">Connected</Badge> : <Badge>Not connected</Badge>}
          </div>
        </div>
      </Card>
      <PasswordCard hasPassword={hasPassword} onChanged={reloadPrefs} />
      <TwoStepCard />
      <SessionsPage embedded />
    </div>
  );
}

function NotificationsTab({ prefs, loading, onSaved }: { prefs: Preferences | undefined; loading: boolean; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [toggles, setToggles] = useState({ emailReminders: prefs?.emailReminders ?? true, weeklySummary: prefs?.weeklySummary ?? true });

  useEffect(() => {
    if (prefs) setToggles({ emailReminders: prefs.emailReminders, weeklySummary: prefs.weeklySummary });
  }, [prefs]);

  async function save(body: Partial<Pick<Preferences, 'emailReminders' | 'weeklySummary'>>) {
    const previous = toggles;
    setToggles({
      emailReminders: body.emailReminders ?? previous.emailReminders,
      weeklySummary: body.weeklySummary ?? previous.weeklySummary,
    });
    setSaving(true);
    try {
      await api('/account/preferences', { method: 'PATCH', body });
      toast.success('Preferences saved.');
      onSaved();
    } catch (err) {
      setToggles(previous);
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeading icon={Bell} subtitle="Account and security messages are always sent.">
        Notification preferences
      </CardHeading>
      {loading && !prefs ? (
        <Spinner label="Loading preferences…" />
      ) : (
        <div className="table-wrap">
          <table className="table table--plain prefs-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Email</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Account & security</td>
                <td>
                  <input type="checkbox" className="checkbox" checked disabled aria-label="Account and security email, always on" />
                </td>
              </tr>
              <tr>
                <td>Payment reminders</td>
                <td>
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={toggles.emailReminders}
                    disabled={saving}
                    aria-label="Payment reminder emails"
                    onChange={(e) => void save({ emailReminders: e.target.checked })}
                  />
                </td>
              </tr>
              <tr>
                <td>Weekly balance summary</td>
                <td>
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={toggles.weeklySummary}
                    disabled={saving}
                    aria-label="Weekly balance summary emails"
                    onChange={(e) => void save({ weeklySummary: e.target.checked })}
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function AppearanceTab() {
  return (
    <Card>
      <CardHeading icon={Palette} subtitle="Choose a theme. System follows your device’s light or dark setting. Applies to this tab; a new tab opens in light.">
        Appearance
      </CardHeading>
      <ThemePicker />
    </Card>
  );
}

function PasswordCard({ hasPassword, onChanged }: { hasPassword: boolean; onChanged: () => void }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (form.next.length < 10 || !/[A-Za-z]/.test(form.next) || !/\d/.test(form.next)) {
      toast.error('New password must be at least 10 characters with a letter and a number.');
      return;
    }
    if (form.next !== form.confirm) {
      toast.error('New passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      const res = await api<{ message: string }>('/account/change-password', {
        method: 'POST',
        body: { ...(hasPassword ? { currentPassword: form.current } : {}), newPassword: form.next },
      });
      setForm({ current: '', next: '', confirm: '' });
      toast.success(res.message);
      onChanged();
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'INVALID_CREDENTIALS'
          ? 'Your current password is incorrect.'
          : err instanceof ApiError && err.code === 'REAUTH_REQUIRED'
            ? 'For your security, sign out and sign in with Google again, then set your password within 15 minutes.'
            : errorMessage(err),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeading
        icon={Lock}
        subtitle={hasPassword ? 'Changing your password signs out all your other devices.' : 'You sign in with Google. Add a password to also sign in with your email.'}
      >
        {hasPassword ? 'Change password' : 'Set a password'}
      </CardHeading>
      <form onSubmit={onSubmit} className="stack account-form" noValidate>
        {hasPassword && (
          <TextField label="Current password" type="password" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
        )}
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters, with a letter and a number."
          value={form.next}
          onChange={(e) => setForm({ ...form, next: e.target.value })}
        />
        <TextField label="Confirm new password" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        <div>
          <Button type="submit" loading={saving} disabled={(hasPassword && !form.current) || !form.next}>
            {hasPassword ? 'Update password' : 'Set password'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PrivacyTab({ hasPassword, loading }: { hasPassword: boolean; loading: boolean }) {
  if (loading) return <Spinner label="Loading privacy…" />;
  return (
    <div className="stack-lg">
      <Card>
        <CardHeading icon={ShieldCheck} subtitle="Download everything SplitKharcha stores about you as an Excel workbook.">
          Export your data
        </CardHeading>
        <a className="btn btn--secondary" href={apiUrl('/account/export')} download>
          <Download size={16} aria-hidden="true" />
          Download my data
        </a>
      </Card>
      <DataCard hasPassword={hasPassword} />
    </div>
  );
}

function DataCard({ hasPassword }: { hasPassword: boolean }) {
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  async function deleteAccount(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/account/delete', { method: 'POST', body: { ...(hasPassword ? { password } : {}), confirm } });
      await logout('/');
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'REAUTH_REQUIRED'
          ? 'For your security, sign out and sign in with Google again, then delete your account within 15 minutes.'
          : errorMessage(err),
      );
      setBusy(false);
    }
  }

  return (
    <Card className="card--danger stack">
      <CardHeading icon={ShieldAlert} danger>
        Danger zone
      </CardHeading>
      <div className="account-split">
        <div>
          <p className="strong">Delete account and data</p>
          <p className="text-sm muted">
            Your name, email and sign-in details are removed. Expenses you shared stay in their groups as “Deleted user” so balances remain correct. Settle up
            first: you can’t delete your account while you owe or are owed money.
          </p>
        </div>
        <Button variant="danger" onClick={() => setOpen(true)}>
          <Trash2 size={16} aria-hidden="true" />
          Delete account
        </Button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <form onSubmit={deleteAccount} className="stack" noValidate>
          <Alert tone="warning">This cannot be undone. Groups where you are the only member are deleted too.</Alert>
          {hasPassword && <TextField label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          <TextField label='Type "DELETE" to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
          <div className="actions">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={busy} disabled={confirm !== 'DELETE' || (hasPassword && !password)}>
              Delete account
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}
