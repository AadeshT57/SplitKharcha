import { useState, type FormEvent } from 'react';
import { Button, Card, ErrorState, Field, Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { toast } from '../../lib/toast';
import type { PlatformSettings } from '../../lib/types';
import { useApi } from '../../lib/useApi';

export function AdminSettingsPage() {
  const { data, error, loading, reload } = useApi<{ settings: PlatformSettings }>('/admin/settings');

  return (
    <>
      <PageHeader title="Platform settings" description="Changes take effect immediately and are recorded in the audit log." />
      {loading && !data && <Spinner label="Loading settings…" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && <SettingsForm initialSettings={data.settings} />}
    </>
  );
}

function SettingsForm({ initialSettings }: { initialSettings: PlatformSettings }) {
  const [initial, setInitial] = useState(initialSettings);
  const [form, setForm] = useState({ ...initialSettings, invitationExpiryDays: String(initialSettings.invitationExpiryDays) });
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const days = Number(form.invitationExpiryDays);
    if (!Number.isInteger(days) || days < 1 || days > 30) {
      toast.error('Invitation expiry must be between 1 and 30 days.');
      return;
    }

    const patch: Partial<PlatformSettings> = {};
    if (form.registrationEnabled !== initial.registrationEnabled) patch.registrationEnabled = form.registrationEnabled;
    if (form.announcement !== initial.announcement) patch.announcement = form.announcement;
    if (days !== initial.invitationExpiryDays) patch.invitationExpiryDays = days;
    if (Object.keys(patch).length === 0) {
      toast.error('Nothing has changed.');
      return;
    }

    setSaving(true);
    try {
      const res = await api<{ settings: PlatformSettings }>('/admin/settings', { method: 'PATCH', body: patch });
      setInitial(res.settings);
      toast.success('Settings saved.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="card--narrow">
      <form onSubmit={onSubmit} className="stack" noValidate>
        <label className="check-option">
          <input
            type="checkbox"
            className="checkbox"
            checked={form.registrationEnabled}
            onChange={(e) => setForm({ ...form, registrationEnabled: e.target.checked })}
          />
          <span>
            <span className="block text-sm strong">Allow new registrations</span>
            <span className="caption">When off, the sign-up form is closed. Existing users can still log in.</span>
          </span>
        </label>
        <Field label="Announcement banner" hint="Shown on public pages. Leave empty to hide. Max 280 characters.">
          {({ id, describedBy }) => (
            <Textarea id={id} aria-describedby={describedBy} maxLength={280} value={form.announcement} onChange={(e) => setForm({ ...form, announcement: e.target.value })} />
          )}
        </Field>
        <Field label="Invitation link expiry (days)" hint="Applies to newly created invite links.">
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              type="number"
              min={1}
              max={30}
              className="control--narrow"
              value={form.invitationExpiryDays}
              onChange={(e) => setForm({ ...form, invitationExpiryDays: e.target.value })}
            />
          )}
        </Field>
        <div>
          <Button type="submit" loading={saving}>
            Save settings
          </Button>
        </div>
      </form>
    </Card>
  );
}
