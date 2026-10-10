import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { GoogleSignInButton, GoogleSignInError } from '../../components/GoogleSignIn';
import { Alert, Button, TextField } from '../../components/ui';
import { AuthCard } from '../../layouts/PublicLayout';
import { ApiError } from '../../lib/api';
export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // PublicOnly redirects (honouring ?next=) once the auth state flips to authenticated.
      await login({ email, password, rememberMe, ...(needsCode ? { totpCode } : {}) });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MFA_REQUIRED') {
        setNeedsCode(true);
        setTimeout(() => codeRef.current?.focus(), 0);
      } else if (err instanceof ApiError) {
        setError(err.code === 'RATE_LIMITED' ? 'Too many attempts. Please wait a few minutes and try again.' : err.message);
        if (err.code === 'MFA_INVALID') setTotpCode('');
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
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
        {needsCode && (
          <TextField
            ref={codeRef}
            label="Authentication code"
            hint="Open your authenticator app and enter the 6-digit code."
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
          />
        )}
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
