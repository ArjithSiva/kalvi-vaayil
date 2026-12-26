import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/authContext.js';
import {
  HealthPanel,
  ModelRegistry,
  ReportsPanel,
  SettingsPanel,
  StoragePanel,
  TodaySummary,
} from './AdminPanels.js';

const TABS = ['overview', 'health', 'models', 'storage', 'settings', 'reports'] as const;

interface AdminStats {
  users: number;
  organizers: number;
  workshops: number;
  registrations: number;
  pendingOrganizers: number;
  openReports: number;
}

interface PendingOrganizer {
  _id: string;
  name: string;
  email: string;
  username: string;
}

interface AuditEntry {
  _id: string;
  action: string;
  targetType: string;
  targetId: string;
  createdAt: string;
}

export function AdminPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>('overview');

  const isAdmin = user?.role === 'admin';

  const statsQuery = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: () => apiFetch<AdminStats>('/api/v1/admin/stats'),
    enabled: isAdmin,
  });

  const requestsQuery = useQuery({
    queryKey: ['admin', 'organizer-requests'],
    queryFn: () => apiFetch<{ items: PendingOrganizer[] }>('/api/v1/admin/organizer-requests'),
    enabled: isAdmin,
  });

  const auditQuery = useQuery({
    queryKey: ['admin', 'audit'],
    queryFn: () => apiFetch<{ items: AuditEntry[] }>('/api/v1/admin/audit'),
    enabled: isAdmin,
  });

  const reviewMutation = useMutation({
    mutationFn: ({ userId, decision }: { userId: string; decision: 'approved' | 'rejected' }) =>
      apiFetch(`/api/v1/admin/organizer-requests/${userId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, canHostPhysicalEvents: decision === 'approved' }),
      }),
    onSuccess: () => {
      setNotice(t('common.success'));
      void qc.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (err) => setNotice(err instanceof Error ? err.message : t('common.error')),
  });

  if (!isAdmin) {
    return (
      <AnimatedContent distance={12}>
        <h1>{t('admin.title')}</h1>
        <p className="kv-muted">{t('admin.forbidden')}</p>
      </AnimatedContent>
    );
  }

  return (
    <div>
      <AnimatedContent distance={12}>
        <h1>{t('admin.title')}</h1>
        <p className="kv-muted">{t('admin.subtitle')}</p>
        {notice && (
          <p className="kv-tag" role="status">
            {notice}
          </p>
        )}
      </AnimatedContent>

      <div className="kv-row" role="tablist">
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            className={`kv-btn ${tab === name ? 'kv-btn-primary' : 'kv-btn-secondary'}`}
            onClick={() => setTab(name)}
          >
            {t(`admin.tab.${name}`)}
          </button>
        ))}
      </div>

      <hr className="stylus-rule" />

      {tab === 'health' && <HealthPanel />}
      {tab === 'models' && <ModelRegistry />}
      {tab === 'storage' && <StoragePanel />}
      {tab === 'settings' && <SettingsPanel />}
      {tab === 'reports' && <ReportsPanel />}
      {tab === 'overview' && <TodaySummary />}

      {tab !== 'overview' ? null : statsQuery.isLoading ? (
        <Skeleton rows={3} />
      ) : statsQuery.data ? (
        <div style={{ overflowX: 'auto' }}>
          <table className="kv-ledger">
            <thead>
              <tr>
                <th>{t('admin.participants')}</th>
                <th>{t('admin.organizers')}</th>
                <th>{t('admin.workshops')}</th>
                <th>{t('admin.registrations')}</th>
                <th>{t('admin.pending')}</th>
                <th>{t('admin.reports')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{statsQuery.data.users}</td>
                <td>{statsQuery.data.organizers}</td>
                <td>{statsQuery.data.workshops}</td>
                <td>{statsQuery.data.registrations}</td>
                <td>{statsQuery.data.pendingOrganizers}</td>
                <td>{statsQuery.data.openReports}</td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'overview' && (
        <div className="kv-split" style={{ marginTop: '1.5rem' }}>
          <AnimatedContent distance={14}>
            <h2>{t('admin.pendingRequests')}</h2>
            {requestsQuery.isLoading ? (
              <Skeleton rows={3} />
            ) : requestsQuery.data && requestsQuery.data.items.length > 0 ? (
              <div className="cord-list">
                {requestsQuery.data.items.map((req) => (
                  <article key={req._id} className="cord-item kv-hero-leaf">
                    <strong>{req.name}</strong>
                    <div className="kv-muted" style={{ fontSize: '0.9rem' }}>
                      {req.email}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                        marginTop: '0.65rem',
                      }}
                    >
                      <button
                        type="button"
                        className="kv-btn kv-btn-primary"
                        onClick={() =>
                          reviewMutation.mutate({ userId: req._id, decision: 'approved' })
                        }
                      >
                        {t('admin.approve')}
                      </button>
                      <button
                        type="button"
                        className="kv-btn kv-btn-mark"
                        onClick={() =>
                          reviewMutation.mutate({ userId: req._id, decision: 'rejected' })
                        }
                      >
                        {t('admin.reject')}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="kv-muted">{t('admin.noRequests')}</p>
            )}
          </AnimatedContent>

          <AnimatedContent distance={14} delayMs={60}>
            <h2>{t('admin.auditLog')}</h2>
            {auditQuery.isLoading ? (
              <Skeleton rows={4} />
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="kv-ledger">
                  <thead>
                    <tr>
                      <th>{t('admin.action')}</th>
                      <th>{t('admin.time')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(auditQuery.data?.items ?? []).slice(0, 20).map((entry) => (
                      <tr key={entry._id}>
                        <td>{entry.action}</td>
                        <td className="kv-muted">{new Date(entry.createdAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AnimatedContent>
        </div>
      )}
    </div>
  );
}
