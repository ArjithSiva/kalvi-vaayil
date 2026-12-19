import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TokenEntry } from '../../components/TokenEntry.js';
import { apiFetch } from '../../lib/api.js';

interface AttendanceSummary {
  totalSessions: number;
  presentSessions: number;
  percentage: number;
}

export function AttendancePanel({ workshopId }: { workshopId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const summary = useQuery({
    queryKey: ['attendance', 'me', workshopId],
    queryFn: () => apiFetch<AttendanceSummary>(`/api/v1/attendance/workshops/${workshopId}/me`),
  });

  const onScan = async (token: string) => {
    await apiFetch('/api/v1/attendance/qr/scan', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
    void qc.invalidateQueries({ queryKey: ['attendance', 'me', workshopId] });
    return t('attendance.marked');
  };

  return (
    <section>
      <h2>{t('attendance.scanTitle')}</h2>
      {summary.data && (
        <p className="kv-muted">
          {t('attendance.myProgress', {
            present: summary.data.presentSessions,
            total: summary.data.totalSessions,
            percent: summary.data.percentage,
          })}
        </p>
      )}
      <TokenEntry
        onSubmit={onScan}
        placeholder={t('attendance.pasteCode')}
        submitLabel={t('attendance.markNow')}
      />
    </section>
  );
}
