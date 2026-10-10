import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Spinner, TextField } from '../../components/ui';
import { AuthCard } from '../../layouts/PublicLayout';
import { ApiError, api, errorMessage } from '../../lib/api';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const { refresh, user } = useAuth();
  const [state, setState] = useState<{ status: 'working' | 'done' | 'error'; message: string }>(
    token ? { status: 'working', message: '' } : { status: 'error', message: 'This verification link is incomplete.' },
  );
  const started = useRef(false);

  useEffect(() => {
    // Guard against React StrictMode double-invocation consuming the single-use token twice.
    if (!token || started.current) return;
    started.current = true;
    api<{ message: string }>('/auth/verify-email', { method: 'POST', body: { token } })
      .then((res) => {
        setState({ status: 'done', message: res.message });
        void refresh();
      })
      .catch((err: unknown) => setState({ status: 'error', message: errorMessage(err) }));
  }, [token, refresh]);

  return (
    <AuthCard title="Email verification">
      <div className="stack">
        {state.status === 'working' && <Spinner label="Verifying your email…" />}
        {state.status === 'done' && <Alert tone="success">{state.message}</Alert>}
        {state.status === 'error' && <Alert>{state.message}</Alert>}
        {state.status !== 'working' && (
          <Link to={user ? '/app/dashboard' : '/login'} className="link">
            {user ? 'Go to dashboard' : 'Go to login'}
          </Link>
        )}
      </div>
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setError('Enter a valid email address.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api<{ message: string }>('/auth/forgot-password', { method: 'POST', body: { email } });
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'RATE_LIMITED' ? 'Too many requests. Please wait before trying again.' : errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCard title="Forgot your password?" subtitle="Enter your email and we’ll send you a link to choose a new one.">
      {message ? (
        <div className="stack">
          <Alert tone="success">{message}</Alert>
          <p className="text-sm muted">The link expires in 20 minutes and can only be used once. Check your spam folder if it doesn’t arrive.</p>
          <Link to="/login" className="link">
            Back to login
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="stack" noValidate>
          {error && <Alert>{error}</Alert>}
          <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" block loading={submitting}>
            Send reset link
          </Button>
          <p className="text-center text-sm">
            <Link to="/login" className="link">
              Back to login
            </Link>
          </p>
        </form>
      )}
    </AuthCard>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; expired: boolean } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldError(null);
    if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setFieldError('Use at least 10 characters, including a letter and a number.');
      return;
    }
    if (password !== confirm) {
      setFieldError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api<{ message: string }>('/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(res.message);
    } catch (err) {
      const expired = err instanceof ApiError && ['TOKEN_EXPIRED', 'TOKEN_USED', 'INVALID_TOKEN'].includes(err.code);
      setError({ message: errorMessage(err), expired });
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <AuthCard title="Reset password">
        <div className="stack">
          <Alert>This reset link is incomplete. Request a new one.</Alert>
          <Link to="/forgot-password" className="link">
            Request a new link
          </Link>
        </div>
      </AuthCard>
    );
  }

  if (done) {
    return (
      <AuthCard title="Password updated">
        <div className="stack">
          <Alert tone="success">{done}</Alert>
          <p className="text-sm muted">For your security, all devices have been signed out.</p>
          <Link to="/login" className="link">
            Log in
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={onSubmit} className="stack" noValidate>
        {error && (
          <Alert>
            {error.message}{' '}
            {error.expired && (
              <Link to="/forgot-password" className="link--inherit strong">
                Request a new link
              </Link>
            )}
          </Alert>
        )}
        <TextField label="New password" type="password" autoComplete="new-password" hint="At least 10 characters, with a letter and a number." value={password} onChange={(e) => setPassword(e.target.value)} />
        <TextField label="Confirm new password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={fieldError ?? undefined} />
        <Button type="submit" block loading={submitting}>
          Update password
        </Button>
      </form>
    </AuthCard>
  );
}

export function NotFoundPage() {
  return (
    <AuthCard title="Page not found" subtitle="The page you were looking for doesn’t exist or you don’t have access to it.">
      <Link to="/" className="link">
        Go home
      </Link>
    </AuthCard>
  );
}
