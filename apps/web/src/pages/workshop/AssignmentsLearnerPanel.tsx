import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../lib/api.js';
import { formatDateTime, safeHttpUrl } from '../../lib/format.js';

interface AssignmentRow {
  _id: string;
  title: string;
  description: string;
  dueDate: string | null;
  maxScore: number;
}

interface SubmissionDoc {
  _id: string;
  content: string;
  filePublicId: string | null;
  fileName: string;
  downloadUrl: string | null;
  score: number | null;
  feedback: string;
  gradedAt: string | null;
  submittedAt: string;
}

interface UploadTicket {
  uploadUrl: string;
  method: 'POST';
  fields: Record<string, string>;
  publicId: string;
}

function AssignmentItem({ assignment }: { assignment: AssignmentRow }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const subQuery = useQuery({
    queryKey: ['my-submission', assignment._id],
    queryFn: () =>
      apiFetch<{ submission: SubmissionDoc | null }>(
        `/api/v1/learning/assignments/${assignment._id}/my-submission`,
      ),
  });

  const submission = subQuery.data?.submission ?? null;
  const isGraded = submission !== null && submission.score !== null;
  const draftContent = content ?? submission?.content ?? '';
  const fileUrl = safeHttpUrl(submission?.downloadUrl ?? undefined);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);

    if (!draftContent.trim() && !file && !submission?.filePublicId) {
      setError(t('assignment.submit.missingInput'));
      return;
    }

    setUploading(true);
    try {
      let filePublicId = submission?.filePublicId ?? undefined;
      let fileName = submission?.fileName ?? undefined;

      if (file) {
        const ticket = await apiFetch<UploadTicket>(
          `/api/v1/learning/assignments/${assignment._id}/upload-ticket`,
          { method: 'POST', body: JSON.stringify({ fileName: file.name }) },
        );
        const formData = new FormData();
        for (const [key, value] of Object.entries(ticket.fields)) {
          formData.append(key, value);
        }
        formData.append('file', file);

        let uploadRes: Response;
        try {
          uploadRes = await fetch(ticket.uploadUrl, {
            method: ticket.method,
            body: formData,
          });
        } catch {
          throw new Error(t('assignment.submit.uploadFailed'));
        }
        if (!uploadRes.ok) {
          throw new Error(t('assignment.submit.uploadFailed'));
        }
        filePublicId = ticket.publicId;
        fileName = file.name;
      }

      await apiFetch(`/api/v1/learning/assignments/${assignment._id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          content: draftContent,
          ...(filePublicId ? { filePublicId } : {}),
          ...(fileName ? { fileName } : {}),
        }),
      });

      setFile(null);
      setContent(null);
      setNotice(t('assignment.submit.saved'));
      void qc.invalidateQueries({ queryKey: ['my-submission', assignment._id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="cord-item">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '0.5rem',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <strong>{assignment.title}</strong>
          <div className="kv-muted" style={{ fontSize: '0.85rem' }}>
            {t('assignment.manage.maxScore')}: {assignment.maxScore}
            {assignment.dueDate ? ` | ${formatDateTime(assignment.dueDate, i18n.language)}` : ''}
          </div>
          {isGraded ? (
            <span className="kv-tag" style={{ marginTop: '0.35rem', display: 'inline-block' }}>
              {t('assignment.submit.gradedBadge', {
                score: submission.score,
                max: assignment.maxScore,
              })}
            </span>
          ) : submission ? (
            <span className="kv-tag" style={{ marginTop: '0.35rem', display: 'inline-block' }}>
              {t('assignment.submit.submittedBadge')}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          style={{ minHeight: 36, padding: '0 0.75rem' }}
          aria-expanded={open}
          onClick={() => setOpen((cur) => !cur)}
        >
          {t('assignment.submit.open')}
        </button>
      </div>

      {open && (
        <div
          style={{
            marginTop: '0.75rem',
            paddingTop: '0.75rem',
            borderTop: '1px solid var(--kv-line)',
          }}
        >
          {assignment.description && (
            <p className="kv-muted" style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>
              {assignment.description}
            </p>
          )}

          {isGraded && submission ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <p className="kv-muted" style={{ margin: 0, fontSize: '0.9rem' }}>
                {t('assignment.submit.gradedReadOnly')}
              </p>
              {submission.content && (
                <div
                  style={{
                    background: 'var(--kv-surface-alt)',
                    padding: '0.75rem',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {submission.content}
                </div>
              )}
              {fileUrl && (
                <a
                  href={fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="kv-btn kv-btn-secondary"
                  style={{ alignSelf: 'flex-start', minHeight: 36, padding: '0 0.75rem' }}
                >
                  {submission.fileName || t('assignment.manage.openFile')}
                </a>
              )}
              {submission.feedback && (
                <div
                  style={{
                    borderLeft: '3px solid var(--kv-accent)',
                    paddingLeft: '0.75rem',
                  }}
                >
                  <strong>{t('assignment.submit.organizerFeedback')}</strong>
                  <p style={{ margin: '0.25rem 0 0', whiteSpace: 'pre-wrap' }}>
                    {submission.feedback}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <form
              onSubmit={onSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}
            >
              <div>
                <label
                  htmlFor={`asgn-content-${assignment._id}`}
                  style={{ display: 'block', fontWeight: 600, marginBottom: '0.3rem' }}
                >
                  {t('assignment.submit.contentLabel')}
                </label>
                <textarea
                  id={`asgn-content-${assignment._id}`}
                  className="kv-input"
                  rows={4}
                  maxLength={10000}
                  placeholder={t('assignment.submit.contentPlaceholder')}
                  value={draftContent}
                  onChange={(e) => setContent(e.target.value)}
                />
              </div>

              {fileUrl && (
                <a
                  href={fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="kv-btn kv-btn-secondary"
                  style={{ alignSelf: 'flex-start', minHeight: 36, padding: '0 0.75rem' }}
                >
                  {submission?.fileName || t('assignment.manage.openFile')}
                </a>
              )}

              <div>
                <label
                  htmlFor={`asgn-file-${assignment._id}`}
                  style={{ display: 'block', fontWeight: 600, marginBottom: '0.3rem' }}
                >
                  {t('assignment.submit.fileLabel')}
                </label>
                <input
                  id={`asgn-file-${assignment._id}`}
                  className="kv-input"
                  type="file"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </div>

              <button
                type="submit"
                className="kv-btn kv-btn-primary"
                style={{ alignSelf: 'flex-start' }}
                disabled={uploading}
              >
                {uploading
                  ? t('assignment.submit.uploading')
                  : submission
                    ? t('assignment.submit.resubmit')
                    : t('assignment.submit.submit')}
              </button>
            </form>
          )}

          {error && (
            <p className="kv-tag kv-tag-mark" role="alert" style={{ marginTop: '0.6rem' }}>
              {error}
            </p>
          )}
          {notice && (
            <p className="kv-tag" role="status" style={{ marginTop: '0.6rem' }}>
              {notice}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function AssignmentsLearnerPanel({ workshopId }: { workshopId: string }) {
  const { t } = useTranslation();

  const assignments = useQuery({
    queryKey: ['assignments', workshopId],
    queryFn: () =>
      apiFetch<{ items: AssignmentRow[] }>(`/api/v1/learning/workshops/${workshopId}/assignments`),
  });

  if (assignments.isLoading) return null;
  const items = assignments.data?.items ?? [];

  return (
    <section>
      <h2>{t('assignment.submit.title')}</h2>
      {items.length === 0 ? (
        <p className="kv-muted">{t('assignment.submit.empty')}</p>
      ) : (
        <div className="cord-list">
          {items.map((a) => (
            <AssignmentItem key={a._id} assignment={a} />
          ))}
        </div>
      )}
    </section>
  );
}
