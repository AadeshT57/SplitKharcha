import { useRef, useState, type FormEvent, type RefObject } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { GoogleSignInButton, GoogleSignInError } from '../../components/GoogleSignIn';
import { Alert, Button, TextField } from '../../components/ui';
import { AuthCard } from '../../layouts/PublicLayout';
import { ApiError, api } from '../../lib/api';

function describeError(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  return err.code === 'RATE_LIMITED' ? 'Too many attempts. Please wait a few minutes and try again.' : err.message;
}

/** Authenticator code, or one of the single-use recovery codes when the phone is not at hand. */
function SecondFactorField({
  useRecovery,
  value,
  onChange,
  onToggle,
  inputRef,
}: {
  useRecovery: boolean;
  value: string;
  onChange: (value: string) => void;
  onToggle: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="stack-sm">
      {useRecovery ? (
        <TextField
          ref={inputRef}
          label="Recovery code"
          hint="Enter one of the codes you saved when you turned on two-step verification, like ABCDE-FGH23. Each code works once."
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          required
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <TextField
          ref={inputRef}
          label="Authentication code"
          hint="Open your authenticator app and enter the 6-digit code."
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
        />
      )}
      <p className="text-sm">
        <button type="button" className="link-button" onClick={onToggle}>
          {useRecovery ? 'Use my authenticator app instead' : 'Can’t use your authenticator? Use a recovery code'}
        </button>
      </p>
    </div>
  );
}

export function LoginPage() {
  const { login, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const googleStep = params.get('mfa') === 'google';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  const factor = () => (useRecovery ? { recoveryCode: code } : { totpCode: code });

  function toggleRecovery() {
    setUseRecovery((v) => !v);
    setCode('');
    setError(null);
    setTimeout(() => codeRef.current?.focus(), 0);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // PublicOnly redirects (honouring ?next=) once the auth state flips to authenticated.
      await login({ email, password, rememberMe, ...(needsCode ? factor() : {}) });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MFA_REQUIRED') {
        setNeedsCode(true);
        setTimeout(() => codeRef.current?.focus(), 0);
      } else {
        setError(describeError(err));
        if (err instanceof ApiError && err.code === 'MFA_INVALID') setCode('');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function onGoogleStep(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { next } = await api<{ next: string }>('/auth/google/mfa', { method: 'POST', body: factor() });
      navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true });
      await refresh();
    } catch (err) {
      setError(describeError(err));
      if (err instanceof ApiError && err.code === 'MFA_INVALID') setCode('');
    } finally {
      setSubmitting(false);
    }
  }

  if (googleStep) {
    return (
      <AuthCard title="One more step" subtitle="Your account has two-step verification turned on.">
        <form onSubmit={onGoogleStep} className="stack" noValidate>
          {error && <Alert>{error}</Alert>}
          <SecondFactorField useRecovery={useRecovery} value={code} onChange={setCode} onToggle={toggleRecovery} inputRef={codeRef} />
          <Button type="submit" block loading={submitting}>
            Verify and log in
          </Button>
          <div className="auth-card__links">
            <Link to="/login" className="link">
              Start again
            </Link>
          </div>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Welcome back" subtitle="Log in to see your groups and balances.">
      <form onSubmit={onSubmit} className="stack" noValidate>
        {error ? <Alert>{error}</Alert> : <GoogleSignInError />}
        <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} readOnly={needsCode} />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          readOnly={needsCode}
        />
        {needsCode && <SecondFactorField useRecovery={useRecovery} value={code} onChange={setCode} onToggle={toggleRecovery} inputRef={codeRef} />}
        <label className="check-option text-sm">
          <input type="checkbox" className="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
          <span>
            Keep me signed in
            <span className="caption block">For up to 7 days on this device. Leave unticked on shared computers.</span>
          </span>
        </label>
        <Button type="submit" block loading={submitting}>
          {needsCode ? 'Verify and log in' : 'Log in'}
        </Button>
        {!needsCode && <GoogleSignInButton rememberMe={rememberMe} />}
        <div className="auth-card__links">
          <Link to="/forgot-password" className="link">
            Forgot password?
          </Link>
          <Link to="/register" className="link">
            Create an account
          </Link>
        </div>
      </form>
    </AuthCard>
  );
}
