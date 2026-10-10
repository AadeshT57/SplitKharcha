import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { GoogleSignInButton } from '../../components/GoogleSignIn';
import { Alert, Button, TextField } from '../../components/ui';
import { AuthCard } from '../../layouts/PublicLayout';
import { ApiError, api } from '../../lib/api';

export function RegisterPage() {
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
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
      if (err instanceof ApiError) {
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
      <AuthCard title="Check your inbox">
        <div className="stack">
          <Alert tone="success">{done}</Alert>
          <p className="text-sm muted">The verification link expires in 24 hours. You can log in now and verify later.</p>
          <Link to="/login" className="link">
            Go to login
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create your account" subtitle="Start splitting expenses with your group in minutes.">
      <form onSubmit={onSubmit} className="stack" noValidate>
        {error && <Alert>{error}</Alert>}
        <TextField label="Full name" autoComplete="name" value={form.name} onChange={set('name')} error={fieldErrors['name']} />
        <TextField label="Email" type="email" autoComplete="email" value={form.email} onChange={set('email')} error={fieldErrors['email']} />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters, with a letter and a number."
          value={form.password}
          onChange={set('password')}
          error={fieldErrors['password']}
        />
        <TextField label="Confirm password" type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} error={fieldErrors['confirm']} />
        <Button type="submit" block loading={submitting}>
          Create account
        </Button>
        <GoogleSignInButton label="Sign up with Google" />
        <p className="text-center text-sm muted">
          Already have an account?{' '}
          <Link to="/login" className="link">
            Log in
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}
