import { Copy, Download, KeyRound, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { api, errorMessage } from '../lib/api';
import { useApi } from '../lib/useApi';
import { Alert, Badge, Button, Card, Modal, Spinner, TextField } from './ui';

type MfaStatus = { enabled: boolean; required: boolean; recoveryCodesRemaining: number };
type Setup = { secret: string; otpauthUri: string; qr: string };
type Dialog = null | 'disable' | 'regenerate';

/** Groups the base32 secret in fours so it can be typed into an authenticator by hand. */
const spaced = (secret: string) => secret.replace(/(.{4})/g, '$1 ').trim();

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `SplitKharcha recovery codes (each works once)\n\n${codes.join('\n')}\n`;

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'splitkharcha-recovery-codes.txt' });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack">
      <Alert tone="warning">
        Save these recovery codes now. They are shown only once. If you lose your phone, each code lets you log in one time.
      </Alert>
      <ol className="recovery-codes" aria-label="Recovery codes">
        {codes.map((c) => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ol>
      <div className="row">
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
        >
          <Copy size={16} aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button variant="secondary" onClick={download}>
          <Download size={16} aria-hidden="true" /> Download
        </Button>
        <Button onClick={onDone}>I’ve saved them</Button>
      </div>
    </div>
  );
}

export function TwoStepCard() {
  const { refresh } = useAuth();
  const status = useApi<MfaStatus>('/account/mfa');
  const prefs = useApi<{ preferences: { hasPassword: boolean } }>('/account/preferences');
  const hasPassword = prefs.data?.preferences.hasPassword ?? true;

  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function reset() {
    setPassword('');
    setCode('');
    setError(null);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const startSetup = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = await api<{ secret: string; otpauthUri: string }>('/account/mfa/setup', {
        method: 'POST',
        body: hasPassword ? { password } : {},
      });
      setSetup({ ...res, qr: await QRCode.toDataURL(res.otpauthUri, { margin: 1, width: 200 }) });
      reset();
    });
  };

  const confirmSetup = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = await api<{ recoveryCodes: string[] }>('/account/mfa/enable', { method: 'POST', body: { code } });
      setSetup(null);
      setCodes(res.recoveryCodes);
      reset();
      status.reload();
      await refresh();
    });
  };

  const disable = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api('/account/mfa/disable', { method: 'POST', body: { code, ...(hasPassword ? { password } : {}) } });
      setDialog(null);
      reset();
      setNotice('Two-step verification is off.');
      status.reload();
      await refresh();
    });
  };

  const regenerate = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = await api<{ recoveryCodes: string[] }>('/account/mfa/recovery-codes', { method: 'POST', body: { code } });
      setDialog(null);
      reset();
      setCodes(res.recoveryCodes);
      status.reload();
    });
  };

  const closeDialog = () => {
    setDialog(null);
    reset();
  };

  const s = status.data;
  const codeHint = 'A 6-digit code from your authenticator app, or one of your recovery codes.';

  return (
    <Card>
      <div className="stack">
        <div className="row-between">
          <h2 className="section-title row">
            <ShieldCheck size={20} aria-hidden="true" /> Two-step verification
          </h2>
          {s && (s.enabled ? <Badge tone="positive">On</Badge> : <Badge>Off</Badge>)}
        </div>
        {status.loading && !s && <Spinner small label="Loading…" />}
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && !dialog && <Alert>{error}</Alert>}

        {codes ? (
          <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
        ) : setup ? (
          <form onSubmit={confirmSetup} className="stack" noValidate>
            <p className="text-sm">
              Scan this QR code with an authenticator app such as Google Authenticator, Microsoft Authenticator or 1Password, then
              enter the 6-digit code it shows.
            </p>
            <div className="mfa-setup">
              <img src={setup.qr} alt="QR code for your authenticator app" width={200} height={200} className="mfa-setup__qr" />
              <div className="stack-sm text-sm">
                <span className="caption">Can’t scan? Enter this key manually:</span>
                <code className="mfa-setup__secret">{spaced(setup.secret)}</code>
              </div>
            </div>
            <TextField
              label="Code from the app"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
            <div className="row">
              <Button type="submit" loading={busy}>
                Turn on
              </Button>
              <Button variant="ghost" onClick={() => setSetup(null)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : s?.enabled ? (
          <>
            <p className="text-sm">
              Logging in needs your password (or Google) and a code from your authenticator app.{' '}
              <span className="strong">
                {s.recoveryCodesRemaining} of 10 recovery codes left.
              </span>
            </p>
            {s.recoveryCodesRemaining <= 3 && (
              <Alert tone="warning">You are running low on recovery codes. Create a new set so you can’t get locked out.</Alert>
            )}
            <div className="row">
              <Button variant="secondary" onClick={() => setDialog('regenerate')}>
                <KeyRound size={16} aria-hidden="true" /> New recovery codes
              </Button>
              {!s.required && (
                <Button variant="ghost" onClick={() => setDialog('disable')}>
                  Turn off
                </Button>
              )}
            </div>
            {s.required && <p className="caption">Administrator accounts must keep two-step verification on.</p>}
          </>
        ) : s ? (
          <form onSubmit={startSetup} className="stack" noValidate>
            <p className="text-sm">
              Protect your account even if your password leaks: logging in will also need a code from an authenticator app on your phone.
            </p>
            {hasPassword ? (
              <TextField
                label="Confirm your password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            ) : (
              <p className="caption">You signed up with Google, so you need to have signed in within the last 15 minutes.</p>
            )}
            <div>
              <Button type="submit" loading={busy}>
                Set up two-step verification
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <Modal open={dialog === 'disable'} onClose={closeDialog} title="Turn off two-step verification">
        <form onSubmit={disable} className="stack" noValidate>
          {error && <Alert>{error}</Alert>}
          <p className="text-sm">Your recovery codes will stop working and logging in will need only your password or Google.</p>
          {hasPassword && (
            <TextField label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          )}
          <TextField label="Code" hint={codeHint} autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
          <div className="row">
            <Button type="submit" variant="danger" loading={busy}>
              Turn off
            </Button>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={dialog === 'regenerate'} onClose={closeDialog} title="Create new recovery codes">
        <form onSubmit={regenerate} className="stack" noValidate>
          {error && <Alert>{error}</Alert>}
          <p className="text-sm">Your current recovery codes will stop working.</p>
          <TextField label="Code" hint={codeHint} autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
          <div className="row">
            <Button type="submit" loading={busy}>
              Create new codes
            </Button>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}
