import { useSearchParams } from 'react-router-dom';
import { apiUrl } from '../lib/api';
import { safeNextPath } from '../lib/format';
import { useApi } from '../lib/useApi';
import { Alert } from './ui';

const ERRORS: Record<string, string> = {
  google_cancelled: 'Google sign-in was cancelled.',
  google_state: 'That sign-in attempt expired. Please try again.',
  google_failed: 'We couldn’t verify your Google account. Please try again.',
  google_not_allowed: 'Administrators must sign in with their password and authenticator code.',
  google_mismatch: 'This email is linked to a different Google account.',
  account_inactive: 'This account is not active. Contact support if you believe this is a mistake.',
  registration_closed: 'New registrations are temporarily closed.',
};

/** Error returned to /login?error=… by the Google callback. */
export function GoogleSignInError() {
  const [params] = useSearchParams();
  const code = params.get('error');
  if (!code || !ERRORS[code]) return null;
  return <Alert>{ERRORS[code]}</Alert>;
}

/** Full-page navigation (not fetch): the server sets a short-lived cookie and redirects to Google. */
export function GoogleSignInButton({ label = 'Continue with Google', rememberMe = false }: { label?: string; rememberMe?: boolean }) {
  const [params] = useSearchParams();
  const { data } = useApi<{ googleEnabled?: boolean }>('/public/settings');
  if (!data?.googleEnabled) return null;
  const query = new URLSearchParams();
  const next = safeNextPath(params.get('next'));
  if (next) query.set('next', next);
  if (rememberMe) query.set('remember', '1');
  const href = apiUrl(`/auth/google/start${query.size ? `?${query.toString()}` : ''}`);
  return (
    <>
      <a href={href} className="btn btn--secondary btn--block google-button">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        {label}
      </a>
      <div className="divider-text">
        <span>or use your email</span>
      </div>
    </>
  );
}
