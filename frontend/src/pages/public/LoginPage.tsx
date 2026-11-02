import { KeyRound, Lock, LogIn, Mail } from 'lucide-react';
import { useRef, useState, type FormEvent, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { usePageTitle } from '../../components/DocumentTitle';
import { GoogleSignInButton, GoogleSignInError } from '../../components/GoogleSignIn';
import { Alert, Button, PasswordField, TextField } from '../../components/ui';
import { RevealText } from '../../components/RevealText';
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

/** Second step after Google sign-in when the account has two-step verification turned on. */
export function GoogleSecondStep() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  usePageTitle('Two-step verification');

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
      const body = useRecovery ? { recoveryCode: code } : { totpCode: code };
      const { next } = await api<{ next: string }>('/auth/google/mfa', { method: 'POST', body });
      navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true });
      await refresh();
    } catch (err) {
      setError(describeError(err));
      if (err instanceof ApiError && err.code === 'MFA_INVALID') setCode('');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-form">
      <header className="auth-form__head">
        <h1 className="auth-form__title">
          <RevealText parts={[{ text: 'One more step' }]} />
        </h1>
        <p className="auth-form__subtitle">Your account has two-step verification turned on.</p>
      </header>
      <form onSubmit={onSubmit} className="auth-form__fields auth-enter" noValidate>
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
    </div>
  );
}

export function LoginForm() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  usePageTitle(needsCode ? 'Two-step verification' : 'Log in');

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
      const factor = useRecovery ? { recoveryCode: code } : { totpCode: code };
      await login({ email, password, rememberMe, ...(needsCode ? factor : {}) });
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

  return (
    <div className="auth-form">
      <header className="auth-form__head">
        <h1 className="auth-form__title">
          <RevealText parts={[{ text: 'Welcome back' }]} />
        </h1>
        <p className="auth-form__subtitle">Log in to see your groups and balances.</p>
      </header>
      <form onSubmit={onSubmit} className="auth-form__fields auth-enter" noValidate>
        {error ? <Alert>{error}</Alert> : <GoogleSignInError />}
        {!needsCode && <GoogleSignInButton rememberMe={rememberMe} />}
        <TextField icon={Mail} placeholder="you@example.com" label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} readOnly={needsCode} />
        <PasswordField
          icon={Lock}
          label="Password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          readOnly={needsCode}
        />
        {needsCode && <SecondFactorField useRecovery={useRecovery} value={code} onChange={setCode} onToggle={toggleRecovery} inputRef={codeRef} />}
        <div className="auth-form__options">
          <label className="check-option text-sm">
            <input type="checkbox" className="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
            <span>Keep me signed in</span>
          </label>
          <Link to="/forgot-password" className="auth-form__forgot">
            <KeyRound size={14} aria-hidden="true" />
            Forgot password?
          </Link>
        </div>
        <Button type="submit" block loading={submitting} className="auth-shine">
          {!submitting && <LogIn size={16} aria-hidden="true" />}
          {needsCode ? 'Verify and log in' : 'Log in'}
        </Button>
      </form>
    </div>
  );
}
