import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';

interface VerifyResult {
  status: 'valid' | 'revoked' | 'not_found';
  certificateNumber?: string;
  participantName?: string;
  workshopTitle?: string;
  issuedAt?: string;
  revokeReason?: string;
}

export function VerifyCertificatePage() {
  const { verificationId } = useParams<{ verificationId: string }>();
  const [params] = useSearchParams();
  const sig = params.get('s') ?? '';
  const { t } = useTranslation();

  const query = useQuery({
    queryKey: ['verify', verificationId, sig],
    queryFn: () =>
      apiFetch<VerifyResult>(
        `/api/v1/certificates/verify/${encodeURIComponent(verificationId ?? '')}?s=${encodeURIComponent(sig)}`,
      ),
    enabled: Boolean(verificationId && sig),
    retry: false,
  });

  if (query.isLoading) return <Skeleton rows={4} />;

  const data = query.data;
  const isValid = data?.status === 'valid';

  return (
    <AnimatedContent distance={16}>
      <section
        style={{
          maxWidth: 680,
          margin: '1.5rem auto',
          background: 'var(--kv-surface)',
          border: '2px solid var(--kv-leaf)',
          outline: '1px solid var(--kv-accent)',
          outlineOffset: -8,
          padding: 'clamp(1.25rem, 4vw, 2rem)',
        }}
      >
        <span className={isValid ? 'kv-tag' : 'kv-tag kv-tag-mark'}>
          {isValid
            ? t('certificate.validHeading')
            : data?.status === 'revoked'
              ? t('certs.revoked')
              : t('certificate.invalidHeading')}
        </span>
        <h1 style={{ marginTop: '0.75rem' }}>{t('certs.verifyTitle')}</h1>
        {isValid && data ? (
          <>
            <p>
              <strong>{data.participantName}</strong> — {data.workshopTitle}
            </p>
            <p className="kv-muted">{data.certificateNumber}</p>
          </>
        ) : (
          <p className="kv-muted">{data?.revokeReason ?? t('certificate.couldNotVerify')}</p>
        )}
      </section>
    </AnimatedContent>
  );
}
