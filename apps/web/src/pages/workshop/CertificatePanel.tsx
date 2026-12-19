import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiDownload, apiFetch } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';

interface CertItem {
  _id: string;
  certificateNumber: string;
  verificationId: string;
  signature: string;
  status: 'issued' | 'revoked';
  issuedAt: string;
  workshopId?: { _id: string } | string;
}

interface EvaluateResult {
  eligible: boolean;
  attendancePercent?: number;
  minPercent?: number;
  quizRequired?: boolean;
  quizPassed?: boolean;
}

const workshopOf = (cert: CertItem): string | undefined =>
  typeof cert.workshopId === 'string' ? cert.workshopId : cert.workshopId?._id;

export function CertificatePanel({ workshopId }: { workshopId: string }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);

  const certs = useQuery({
    queryKey: ['certificates', 'me'],
    queryFn: () => apiFetch<{ items: CertItem[] }>('/api/v1/certificates/me'),
  });
  const mine = certs.data?.items.find((c) => workshopOf(c) === workshopId);

  const evaluate = useMutation({
    mutationFn: () =>
      apiFetch<EvaluateResult>(`/api/v1/certificates/workshops/${workshopId}/evaluate`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      if (res.eligible) {
        setMessage(t('certs.issuedNow'));
        void qc.invalidateQueries({ queryKey: ['certificates', 'me'] });
      } else {
        const parts = [
          t('certs.notEligible', {
            attendance: res.attendancePercent ?? 0,
            min: res.minPercent ?? 0,
          }),
        ];
        if (res.quizRequired && !res.quizPassed) parts.push(t('certs.quizNeeded'));
        setMessage(parts.join(' '));
      }
    },
    onError: (err) => setMessage(err instanceof Error ? err.message : t('common.error')),
  });

  const download = async () => {
    if (!mine) return;
    try {
      await apiDownload(`/api/v1/certificates/${mine._id}/pdf`, `${mine.certificateNumber}.pdf`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t('common.error'));
    }
  };

  return (
    <section>
      <h2>{t('nav.certificates')}</h2>
      {mine ? (
        <div className="cord-item" style={{ border: '2px solid var(--kv-leaf)', padding: '1rem' }}>
          <span className={mine.status === 'revoked' ? 'kv-tag kv-tag-mark' : 'kv-tag'}>
            {mine.status === 'revoked' ? t('certs.revoked') : t('certificate.approved')}
          </span>
          <p style={{ margin: '0.5rem 0 0' }}>
            {t('certs.number', { number: mine.certificateNumber })}
          </p>
          <p className="kv-muted" style={{ margin: 0 }}>
            {t('certs.issued', { date: formatDate(mine.issuedAt, i18n.language) })}
          </p>
          <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
            <button type="button" className="kv-btn kv-btn-primary" onClick={() => void download()}>
              {t('certs.download')}
            </button>
            <Link
              className="kv-btn kv-btn-secondary"
              to={`/verify/${mine.verificationId}?s=${encodeURIComponent(mine.signature)}`}
            >
              {t('certs.verify')}
            </Link>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          disabled={evaluate.isPending}
          onClick={() => evaluate.mutate()}
        >
          {t('workshop.evaluateCert')}
        </button>
      )}
      {message && (
        <p className="kv-tag" role="status" style={{ marginTop: '0.75rem' }}>
          {message}
        </p>
      )}
    </section>
  );
}
