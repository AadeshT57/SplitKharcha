import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { usePageTitle } from '../../components/DocumentTitle';
import { Alert, Button, Card, Spinner } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/format';

type Preview = { groupName: string; invitedBy: string; memberCount: number; expiresAt: string; alreadyMember: boolean; groupId: string | null };

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const navigate = useNavigate();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(token ? null : 'This invitation link is incomplete.');
  const [joining, setJoining] = useState(false);
  usePageTitle(preview ? `Join ${preview.groupName}` : null);

  useEffect(() => {
    if (!token) return;
    api<{ invitation: Preview }>('/invitations/preview', { method: 'POST', body: { token } })
      .then((res) => setPreview(res.invitation))
      .catch((err: unknown) => setError(errorMessage(err)));
  }, [token]);

  return (
    <Card className="card--centered stack">
      <h1 className="page-title">Group invitation</h1>
      {!preview && !error && <Spinner label="Checking invitation…" />}
      {error && (
        <>
          <Alert>{error}</Alert>
          <Link to="/app/groups" className="link">
            Go to your groups
          </Link>
        </>
      )}
      {preview && !error && (
        <>
          <p className="text-sm">
            <strong>{preview.invitedBy}</strong> invited you to join <strong>{preview.groupName}</strong> ({preview.memberCount} member
            {preview.memberCount === 1 ? '' : 's'}).
          </p>
          <p className="text-xs muted">Members can see the group’s expenses, balances and member emails. Link expires {formatDate(preview.expiresAt)}.</p>
          {preview.alreadyMember && preview.groupId ? (
            <div className="row row--center">
              <Button onClick={() => navigate(`/app/groups/${preview.groupId}`)}>You’re already a member — open group</Button>
            </div>
          ) : (
            <div className="row row--center">
              <Button
                loading={joining}
                onClick={async () => {
                  setJoining(true);
                  try {
                    const res = await api<{ groupId: string }>('/invitations/accept', { method: 'POST', body: { token } });
                    navigate(`/app/groups/${res.groupId}`, { replace: true });
                  } catch (err) {
                    setError(errorMessage(err));
                    setJoining(false);
                  }
                }}
              >
                Join group
              </Button>
              <Button variant="secondary" onClick={() => navigate('/app/dashboard')}>
                Not now
              </Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
