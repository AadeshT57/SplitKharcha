import { Lock, Mail, ShieldCheck, User, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { GoogleSignInButton } from '../../components/GoogleSignIn';
import { Alert, Button, PasswordField, TextField } from '../../components/ui';
import { RevealText } from '../../components/RevealText';
import { ApiError, api } from '../../lib/api';

export function RegisterForm() {
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs['name'] = 'Enter your name';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) errs['email'] = 'Enter a valid email address';
    if (form.password.length < 10) errs['password'] = 'Use at least 10 characters';
    else if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) errs['password'] = 'Include at least one letter and one number';
    if (form.confirm !== form.password) errs['confirm'] = 'Passwords do not match';
    return errs;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setEmailTaken(false);
    const errs = validate();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const res = await api<{ message: string }>('/auth/register', {
        method: 'POST',
        body: { name: form.name, email: form.email, password: form.password },
      });
      setDone(res.message);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_TAKEN') {
        setFieldErrors({ email: 'This email is already registered' });
        setEmailTaken(true);
      } else if (err instanceof ApiError) {
        setFieldErrors(err.fieldErrors());
        setError(err.code === 'VALIDATION_ERROR' ? 'Please fix the highlighted fields.' : err.message);
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="auth-form">
        <header className="auth-form__head">
          <h1 className="auth-form__title">
          <RevealText parts={[{ text: 'Check your inbox' }]} />
        </h1>
          <p className="auth-form__subtitle">We’ve sent a verification link to {form.email}.</p>
        </header>
        <div className="auth-form__fields auth-enter">
          <Alert tone="success">{done}</Alert>
          <p className="text-sm muted">The verification link expires in 24 hours. You can log in now and verify later.</p>
          <Link to="/login" className="btn btn--primary btn--block">
            Go to login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-form">
      <header className="auth-form__head">
        <h1 className="auth-form__title">
          <RevealText parts={[{ text: 'Create your account' }]} />
        </h1>
        <p className="auth-form__subtitle">Start splitting expenses with your group in minutes.</p>
      </header>
      <form onSubmit={onSubmit} className="auth-form__fields auth-enter" noValidate>
        {error && <Alert>{error}</Alert>}
        {emailTaken && (
          <Alert>
            An account with this email already exists.{' '}
            <Link to="/login" className="link--inherit strong">
              Log in
            </Link>{' '}
            or{' '}
            <Link to="/forgot-password" className="link--inherit strong">
              reset your password
            </Link>
            .
          </Alert>
        )}
        <GoogleSignInButton label="Sign up with Google" />
        <TextField icon={User} placeholder="Aarav Sharma" label="Full name" autoComplete="name" value={form.name} onChange={set('name')} error={fieldErrors['name']} />
        <TextField icon={Mail} placeholder="you@example.com" label="Email" type="email" autoComplete="email" value={form.email} onChange={set('email')} error={fieldErrors['email']} />
        <PasswordField
          icon={Lock}
          label="Password"
          autoComplete="new-password"
          hint="At least 10 characters, with a letter and a number."
          value={form.password}
          onChange={set('password')}
          error={fieldErrors['password']}
        />
        <PasswordField icon={ShieldCheck} label="Confirm password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} error={fieldErrors['confirm']} />
        <p className="auth-form__terms">
          By signing up, you agree to the{' '}
          <Link to="/terms" className="link">
            Terms of Use
          </Link>{' '}
          and{' '}
          <Link to="/privacy" className="link">
            Privacy Policy
          </Link>
          .
        </p>
        <Button type="submit" block loading={submitting} className="auth-shine">
          {!submitting && <UserPlus size={16} aria-hidden="true" />}
          Create account
        </Button>
      </form>
    </div>
  );
}
