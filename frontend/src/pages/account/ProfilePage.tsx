import { Download, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Button, Card, Modal, PageHeader, SectionTitle, Spinner, TextField } from '../../components/ui';
import { ApiError, api, apiUrl, errorMessage } from '../../lib/api';
import { titleCase } from '../../lib/format';
import type { Preferences } from '../../lib/types';
import { useApi } from '../../lib/useApi';
import { ThemePicker } from '../../components/ThemePicker';

type Message = { tone: 'success' | 'error' | 'info'; text: string } | null;

export function ProfilePage() {
  const { user, refresh } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [profileMsg, setProfileMsg] = useState<Message>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const prefsQuery = useApi<{ preferences: Preferences }>('/account/preferences');

  if (!user) return null;
  const isCustomer = user.role === 'CUSTOMER';
  const prefs = prefsQuery.data?.preferences;

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setProfileMsg(null);
    setSavingProfile(true);
    try {
      await api('/account/profile', { method: 'PATCH', body: { name } });
      await refresh();
      setProfileMsg({ tone: 'success', text: 'Profile updated.' });
    } catch (err) {
      setProfileMsg({ tone: 'error', text: errorMessage(err) });
    } finally {
      setSavingProfile(false);
    }
  }

  return (
    <>
      <PageHeader title="Profile" description="Your account, preferences and data." />
      <div className="columns columns--equal">
        <Card className="stack">
          <SectionTitle>Account</SectionTitle>
          <dl className="details">
            <dt>Email</dt>
            <dd className="break-all">{user.email}</dd>
            <dt>Role</dt>
            <dd>{titleCase(user.role)}</dd>
            <dt>Status</dt>
            <dd>
              <Badge tone={user.status === 'ACTIVE' ? 'green' : 'gold'}>{titleCase(user.status)}</Badge>
            </dd>
            {user.role === 'ADMIN' && (
              <>
                <dt>MFA</dt>
                <dd>{user.mfaEnabled ? <Badge tone="green">Enabled</Badge> : <Badge tone="red">Not enrolled</Badge>}</dd>
              </>
            )}
            {prefs?.googleLinked && (
              <>
                <dt>Sign-in</dt>
                <dd>
                  <Badge tone="green">Google linked</Badge>
                </dd>
              </>
            )}
          </dl>
          <form onSubmit={saveProfile} className="stack divider-top" noValidate>
            {profileMsg && <Alert tone={profileMsg.tone}>{profileMsg.text}</Alert>}
            <TextField label="Display name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            <div>
              <Button type="submit" loading={savingProfile} disabled={!name.trim() || name === user.name}>
                Save
              </Button>
            </div>
          </form>
          <div className="divider-top">
            <ThemePicker />
          </div>
        </Card>
        {prefsQuery.loading && !prefs ? <Spinner /> : <PasswordCard hasPassword={prefs?.hasPassword ?? true} onChanged={prefsQuery.reload} />}
      </div>

      {isCustomer && prefs && (
        <div className="columns columns--equal section-gap">
          <PreferencesCard prefs={prefs} onSaved={prefsQuery.reload} />
          <DataCard hasPassword={prefs.hasPassword} />
        </div>
      )}
    </>
  );
}

function PreferencesCard({ prefs, onSaved }: { prefs: Preferences; onSaved: () => void }) {
  const [upiId, setUpiId] = useState(prefs.upiId ?? '');
  const [msg, setMsg] = useState<Message>(null);
  const [saving, setSaving] = useState(false);
  // Checkboxes reflect the click immediately and roll back if the save fails.
  const [toggles, setToggles] = useState({ emailReminders: prefs.emailReminders, weeklySummary: prefs.weeklySummary });

  async function save(body: Partial<Pick<Preferences, 'emailReminders' | 'weeklySummary'>> & { upiId?: string }) {
    const previous = toggles;
    setToggles({
      emailReminders: body.emailReminders ?? previous.emailReminders,
      weeklySummary: body.weeklySummary ?? previous.weeklySummary,
    });
    setSaving(true);
    setMsg(null);
    try {
      await api('/account/preferences', { method: 'PATCH', body });
      setMsg({ tone: 'success', text: 'Preferences saved.' });
      onSaved();
    } catch (err) {
      setToggles(previous);
      setMsg({ tone: 'error', text: err instanceof ApiError ? (err.fieldErrors()['upiId'] ?? err.message) : errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="stack">
      <SectionTitle subtitle="Emails SplitKharcha sends you, and how friends can pay you back.">Preferences</SectionTitle>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <label className="row">
        <input type="checkbox" className="checkbox" checked={toggles.emailReminders} disabled={saving} onChange={(e) => void save({ emailReminders: e.target.checked })} />
        Let group members send me payment reminders
      </label>
      <label className="row">
        <input type="checkbox" className="checkbox" checked={toggles.weeklySummary} disabled={saving} onChange={(e) => void save({ weeklySummary: e.target.checked })} />
        Weekly summary email of my balances
      </label>
      <form
        className="stack divider-top"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save({ upiId: upiId.trim() });
        }}
      >
        <TextField
          label="UPI ID (optional)"
          placeholder="yourname@okbank"
          maxLength={100}
          value={upiId}
          onChange={(e) => setUpiId(e.target.value)}
          hint="Shown only to group members who owe you in INR groups, so they can pay with one tap."
        />
        <div>
          <Button type="submit" variant="secondary" loading={saving} disabled={upiId.trim() === (prefs.upiId ?? '')}>
            Save UPI ID
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordCard({ hasPassword, onChanged }: { hasPassword: boolean; onChanged: () => void }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [msg, setMsg] = useState<Message>(null);
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (form.next.length < 10 || !/[A-Za-z]/.test(form.next) || !/\d/.test(form.next)) {
      return setMsg({ tone: 'error', text: 'New password must be at least 10 characters with a letter and a number.' });
    }
    if (form.next !== form.confirm) return setMsg({ tone: 'error', text: 'New passwords do not match.' });
    setSaving(true);
    try {
      const res = await api<{ message: string }>('/account/change-password', {
        method: 'POST',
        body: { ...(hasPassword ? { currentPassword: form.current } : {}), newPassword: form.next },
      });
      setForm({ current: '', next: '', confirm: '' });
      setMsg({ tone: 'success', text: res.message });
      onChanged();
    } catch (err) {
      setMsg({
        tone: 'error',
        text:
          err instanceof ApiError && err.code === 'INVALID_CREDENTIALS'
            ? 'Your current password is incorrect.'
            : err instanceof ApiError && err.code === 'REAUTH_REQUIRED'
              ? 'For your security, sign out and sign in with Google again, then set your password within 15 minutes.'
              : errorMessage(err),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <SectionTitle subtitle={hasPassword ? 'Changing your password signs out all your other devices.' : 'You sign in with Google. Add a password to also sign in with your email.'}>
        {hasPassword ? 'Change password' : 'Set a password'}
      </SectionTitle>
      <form onSubmit={onSubmit} className="stack" noValidate>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {hasPassword && (
          <TextField label="Current password" type="password" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
        )}
        <TextField label="New password" type="password" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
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

function DataCard({ hasPassword }: { hasPassword: boolean }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function deleteAccount(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api('/account/delete', { method: 'POST', body: { ...(hasPassword ? { password } : {}), confirm } });
      await logout();
      navigate('/', { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'REAUTH_REQUIRED'
          ? 'For your security, sign out and sign in with Google again, then delete your account within 15 minutes.'
          : errorMessage(err),
      );
      setBusy(false);
    }
  }

  return (
    <Card className="stack">
      <SectionTitle subtitle="Download everything SplitKharcha stores about you, or delete your account.">Your data</SectionTitle>
      <div>
        <a className="btn btn--secondary" href={apiUrl('/account/export')} download>
          <Download size={16} aria-hidden="true" />
          Download my data (JSON)
        </a>
      </div>
      <div className="divider-top stack">
        <p className="text-sm muted">
          Deleting your account removes your name, email and sign-in details. Expenses you shared with others stay in their groups as “Deleted user” so their
          balances remain correct. Settle up first: you can’t delete your account while you owe or are owed money.
        </p>
        <div>
          <Button variant="danger" onClick={() => setOpen(true)}>
            <Trash2 size={16} aria-hidden="true" />
            Delete my account
          </Button>
        </div>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Delete your account?">
        <form onSubmit={deleteAccount} className="stack" noValidate>
          <Alert tone="warning">This cannot be undone. Groups where you are the only member are deleted too.</Alert>
          {error && <Alert>{error}</Alert>}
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
