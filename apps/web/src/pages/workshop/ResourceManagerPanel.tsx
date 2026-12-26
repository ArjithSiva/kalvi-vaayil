import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../lib/api.js';
import { safeHttpUrl } from '../../lib/format.js';

interface ResourceRow {
  _id: string;
  title: string;
  description?: string;
  type: 'pdf' | 'doc' | 'link';
  targetAudience?: string;
  downloadUrl?: string;
}

interface UploadTicket {
  uploadUrl: string;
  method: 'POST';
  fields: Record<string, string>;
  publicId: string;
}

export function ResourceManagerPanel({ workshopId }: { workshopId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<'pdf' | 'doc' | 'link'>('pdf');
  const [targetAudience, setTargetAudience] = useState<'all' | 'online' | 'physical'>('all');
  const [externalUrl, setExternalUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resources = useQuery({
    queryKey: ['resources', workshopId],
    queryFn: () =>
      apiFetch<{ items: ResourceRow[] }>(`/api/v1/learning/workshops/${workshopId}/resources`),
  });

  const deleteMutation = useMutation({
    mutationFn: (resourceId: string) =>
      apiFetch(`/api/v1/learning/resources/${resourceId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setError(null);
      setNotice(t('resource.upload.deleted'));
      void qc.invalidateQueries({ queryKey: ['resources', workshopId] });
    },
    onError: (err) => {
      setNotice(null);
      setError(err instanceof Error ? err.message : t('common.error'));
    },
  });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);

    if (type !== 'link' && !file) {
      setError(t('resource.upload.missingFile'));
      return;
    }

    setUploading(true);
    try {
      let filePublicId: string | undefined;

      if (type !== 'link' && file) {
        const ticket = await apiFetch<UploadTicket>(
          `/api/v1/learning/workshops/${workshopId}/resources/upload-ticket`,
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
          throw new Error(t('resource.upload.failed'));
        }
        if (!uploadRes.ok) {
          throw new Error(t('resource.upload.failed'));
        }
        filePublicId = ticket.publicId;
      }

      await apiFetch(`/api/v1/learning/workshops/${workshopId}/resources`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          type,
          targetAudience,
          ...(type === 'link' ? { externalUrl } : { filePublicId }),
        }),
      });

      setTitle('');
      setDescription('');
      setExternalUrl('');
      setFile(null);
      setNotice(t('resource.upload.saved'));
      void qc.invalidateQueries({ queryKey: ['resources', workshopId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <section
      style={{
        marginTop: '1.5rem',
        paddingTop: '1.25rem',
        borderTop: '1px solid var(--kv-line)',
      }}
    >
      <h3>{t('resource.upload.title')}</h3>

      <form
        onSubmit={onSubmit}
        style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}
      >
        <input
          className="kv-input"
          placeholder={t('resource.upload.resourceTitle')}
          required
          minLength={2}
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className="kv-input"
          rows={2}
          maxLength={1000}
          placeholder={t('resource.upload.description')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <label style={{ flex: '1 1 160px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{t('resource.upload.type')}</span>
            <select
              className="kv-input"
              value={type}
              onChange={(e) => {
                const next = e.target.value as 'pdf' | 'doc' | 'link';
                setType(next);
                setError(null);
              }}
            >
              <option value="pdf">{t('resource.upload.typePdf')}</option>
              <option value="doc">{t('resource.upload.typeDoc')}</option>
              <option value="link">{t('resource.upload.typeLink')}</option>
            </select>
          </label>

          <label style={{ flex: '1 1 160px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
              {t('organizer.resources.target')}
            </span>
            <select
              className="kv-input"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value as 'all' | 'online' | 'physical')}
            >
              <option value="all">{t('organizer.resources.targetAll')}</option>
              <option value="online">{t('organizer.resources.targetOnline')}</option>
              <option value="physical">{t('organizer.resources.targetPhysical')}</option>
            </select>
          </label>
        </div>

        {type === 'link' ? (
          <input
            className="kv-input"
            type="url"
            required
            placeholder={t('resource.upload.url')}
            value={externalUrl}
            onChange={(e) => setExternalUrl(e.target.value)}
          />
        ) : (
          <div>
            <label
              htmlFor={`res-file-${workshopId}`}
              style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', marginBottom: 4 }}
            >
              {t('resource.upload.file')}
            </label>
            <input
              id={`res-file-${workshopId}`}
              className="kv-input"
              type="file"
              accept={type === 'pdf' ? '.pdf,application/pdf' : '.doc,.docx,application/msword'}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <p className="kv-muted" style={{ margin: '0.3rem 0 0', fontSize: '0.85rem' }}>
              {t('resource.upload.fileHint')}
            </p>
          </div>
        )}

        <button
          type="submit"
          className="kv-btn kv-btn-primary"
          style={{ alignSelf: 'flex-start' }}
          disabled={uploading}
        >
          {uploading ? t('resource.upload.uploading') : t('resource.upload.submit')}
        </button>
      </form>

      {error && (
        <p className="kv-tag kv-tag-mark" role="alert" style={{ marginTop: '0.65rem' }}>
          {error}
        </p>
      )}
      {notice && (
        <p className="kv-tag" role="status" style={{ marginTop: '0.65rem' }}>
          {notice}
        </p>
      )}

      {(resources.data?.items ?? []).length > 0 && (
        <div className="cord-list" style={{ marginTop: '1rem' }}>
          {resources.data?.items.map((r) => {
            const url = safeHttpUrl(r.downloadUrl);
            return (
              <div
                key={r._id}
                className="cord-item"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <strong>{r.title}</strong>{' '}
                  <span className="kv-muted" style={{ fontSize: '0.85rem' }}>
                    ({r.type})
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  {url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="kv-btn kv-btn-secondary"
                      style={{ minHeight: 36, padding: '0 0.7rem' }}
                    >
                      {t('workshop.openResource')}
                    </a>
                  )}
                  <button
                    type="button"
                    className="kv-btn kv-btn-mark"
                    style={{ minHeight: 36, padding: '0 0.7rem' }}
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(r._id)}
                  >
                    {t('common.delete')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
