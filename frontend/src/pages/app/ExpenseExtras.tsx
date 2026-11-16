import { useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Card, ConfirmDialog, EmptyState, SectionTitle, Spinner, Textarea } from '../../components/ui';
import { api, apiUrl, errorMessage } from '../../lib/api';
import { toast } from '../../lib/toast';
import { formatDateTime, formatRelative } from '../../lib/format';
import { undoable } from '../../lib/undo';
import type { Attachment, ExpenseComment, GroupMember } from '../../lib/types';
import { useApi } from '../../lib/useApi';

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_BYTES = 4 * 1024 * 1024;

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ReceiptsCard({ base, canUpload, readOnly, onChanged }: { base: string; canUpload: boolean; readOnly: boolean; onChanged: () => void }) {
  const { data, error, loading, reload } = useApi<{ attachments: Attachment[] }>(`${base}/attachments`);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Attachment | null>(null);

  async function upload(file: File) {
    setActionError(null);
    if (!ACCEPTED.includes(file.type)) return setActionError('Choose a JPEG, PNG or WebP photo, or a PDF.');
    if (file.size > MAX_BYTES) return setActionError('Receipts can be at most 4 MB.');
    setBusy(true);
    try {
      await api(`${base}/attachments`, { method: 'POST', file });
      reload();
      onChanged();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  const attachments = data?.attachments ?? [];
  return (
    <Card>
      <div className="row-between">
        <SectionTitle subtitle="Photos or PDFs of the bill, visible to group members.">Receipts</SectionTitle>
        {canUpload && !readOnly && attachments.length < 5 && (
          <>
            <input ref={input} type="file" accept={ACCEPTED.join(',')} capture="environment" className="sr-only" id="receipt-upload" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            <Button variant="secondary" loading={busy} onClick={() => input.current?.click()}>
              Add receipt
            </Button>
          </>
        )}
      </div>
      {error && <Alert>{error.message}</Alert>}
      {loading && !data ? (
        <Spinner small />
      ) : attachments.length === 0 ? (
        <p className="muted small">No receipts yet.</p>
      ) : (
        <ul className="receipt-list">
          {attachments.map((a) => (
            <li key={a.id} className="receipt">
              {a.contentType.startsWith('image/') ? (
                <a href={apiUrl(`${base}/attachments/${a.id}/file`)} target="_blank" rel="noopener noreferrer" className="receipt__thumb">
                  <img src={apiUrl(`${base}/attachments/${a.id}/file`)} alt={`Receipt ${a.fileName}`} loading="lazy" />
                </a>
              ) : (
                <a href={apiUrl(`${base}/attachments/${a.id}/file`)} className="receipt__thumb receipt__thumb--pdf">
                  PDF
                </a>
              )}
              <div className="receipt__meta">
                <span className="truncate strong">{a.fileName}</span>
                <span className="muted text-xs">
                  {formatSize(a.sizeBytes)} · {a.uploadedBy.name}
                </span>
              </div>
              {!readOnly && (
                <Button variant="ghost" aria-label={`Remove ${a.fileName}`} onClick={() => setRemoving(a)}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove this receipt?"
        message="The file will be deleted for everyone in the group."
        confirmLabel="Remove"
        danger
        loading={busy}
        error={actionError}
        onClose={() => {
          setRemoving(null);
          setActionError(null);
        }}
        onConfirm={async () => {
          if (!removing) return;
          setBusy(true);
          try {
            await api(`${base}/attachments/${removing.id}`, { method: 'DELETE' });
            setRemoving(null);
            reload();
            onChanged();
          } catch (err) {
            setActionError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      />
    </Card>
  );
}

function mentionQuery(text: string): string | null {
  const match = /(?:^|\s)@([^\s@]*)$/.exec(text);
  return match ? (match[1] ?? '') : null;
}

function CommentText({ text }: { text: string }) {
  const parts = text.split(/(@[^\s@]+)/g);
  return (
    <p className="pre-wrap">
      {parts.map((part, index) =>
        part.startsWith('@') ? (
          <span key={index} className="mention">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  );
}

export function CommentsCard({ base, readOnly, members = [] }: { base: string; readOnly: boolean; members?: GroupMember[] }) {
  const { data, error, loading, reload } = useApi<{ comments: ExpenseComment[] }>(`${base}/comments`);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api(`${base}/comments`, { method: 'POST', body: { body } });
      setBody('');
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function remove(id: string) {
    undoable(`comment-${id}`, 'Comment will be deleted.', () => {
      void api(`${base}/comments/${id}`, { method: 'DELETE' })
        .then(() => reload())
        .catch((err: unknown) => toast.error(errorMessage(err)));
    });
  }

  const query = mentionQuery(body);
  const suggestions = query === null ? [] : members.filter((m) => m.name.toLowerCase().includes(query.toLowerCase())).slice(0, 5);
  const comments = data?.comments ?? [];
  return (
    <Card>
      <SectionTitle subtitle="Ask a question or explain the bill.">Comments</SectionTitle>
      {error && <Alert>{error.message}</Alert>}
      {loading && !data ? (
        <Spinner small />
      ) : comments.length === 0 ? (
        <EmptyState title="No comments yet" />
      ) : (
        <ul className="comment-list">
          {comments.map((c) => (
            <li key={c.id} className="comment">
              <div className="row-between">
                <span className="strong">{c.author.name}</span>
                <span className="row">
                  <time className="muted text-xs" dateTime={c.createdAt} title={formatDateTime(c.createdAt)}>
                    {formatRelative(c.createdAt)}
                  </time>
                  {c.canDelete && !readOnly && (
                    <button type="button" className="link-button text-xs" onClick={() => remove(c.id)}>
                      Delete
                    </button>
                  )}
                </span>
              </div>
              <CommentText text={c.body} />
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form onSubmit={submit} className="stack divider-top">
          {suggestions.length > 0 && (
            <ul className="mention-list">
              {suggestions.map((member) => (
                <li key={member.id}>
                  <button
                    type="button"
                    className="mention-list__item"
                    onClick={() => setBody((current) => current.replace(/@[^\s@]*$/, `@${member.name} `))}
                  >
                    {member.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Textarea aria-label="Write a comment" placeholder="Write a comment… Use @ to mention someone" maxLength={1000} rows={2} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="actions">
            <Button type="submit" loading={busy} disabled={!body.trim()}>
              Post comment
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
