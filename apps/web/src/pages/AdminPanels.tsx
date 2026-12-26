import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '../components/Skeleton.js';
import { apiFetch } from '../lib/api.js';

const when = (value: string | null, lang: string) =>
  value ? new Date(value).toLocaleString(lang) : '—';
const megabytes = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function TodaySummary() {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ['admin', 'summary'],
    queryFn: () => apiFetch<Record<string, number>>('/api/v1/system/summary'),
  });
  const keys = [
    'newUsers',
    'registrations',
    'submissions',
    'attendance',
    'certificates',
    'posts',
  ] as const;
  return (
    <section>
      <h2>{t('admin.today')}</h2>
      <div className="kv-grid">
        {keys.map((key) => (
          <div key={key} className="kv-card">
            <div className="kv-stat">{query.data?.[key] ?? '—'}</div>
            <div className="kv-muted">{t(`admin.today.${key}`)}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

interface Service {
  id: string;
  status: 'up' | 'down' | 'unknown' | 'not_configured';
  detail: string;
  lastOkAt: string | null;
  lastError: string;
  lastErrorAt: string | null;
}

export function HealthPanel() {
  const { t, i18n } = useTranslation();
  const query = useQuery({
    queryKey: ['admin', 'health'],
    queryFn: () => apiFetch<{ services: Service[] }>('/api/v1/system/health'),
    refetchInterval: 30_000,
  });
  if (query.isLoading) return <Skeleton rows={5} />;
  if (query.error) return <p role="alert">{message(query.error)}</p>;
  return (
    <div className="kv-stack">
      {query.data?.services.map((s) => (
        <article key={s.id} className="kv-card">
          <div className="kv-row" style={{ justifyContent: 'space-between' }}>
            <strong>{t(`health.service.${s.id}`)}</strong>
            <span className={`kv-tag ${s.status === 'down' ? 'kv-tag-mark' : ''}`}>
              {t(`health.status.${s.status}`)}
            </span>
          </div>
          {s.detail && <div className="kv-muted">{s.detail}</div>}
          {s.lastOkAt && (
            <div className="kv-muted">
              {t('health.lastOk')}: {when(s.lastOkAt, i18n.language)}
            </div>
          )}
          {s.lastError && (
            <div style={{ color: 'var(--kv-mark)', overflowWrap: 'anywhere' }}>
              {t('health.lastError')} ({when(s.lastErrorAt, i18n.language)}): {s.lastError}
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

interface Model {
  _id: string;
  provider: 'groq' | 'gemini';
  modelId: string;
  contextWindow: number;
  available: boolean;
  status?: 'untested' | 'working' | 'failing';
  lastCheckedAt: string | null;
  lastError: string;
  firstSeenAt: string;
}

export function ModelRegistry() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const query = useQuery({
    queryKey: ['admin', 'models'],
    queryFn: () => apiFetch<{ items: Model[]; providers: string[] }>('/api/v1/ai/registry'),
  });
  const done = () => qc.invalidateQueries({ queryKey: ['admin'] });

  const refresh = useMutation({
    mutationFn: () => apiFetch('/api/v1/ai/models/refresh', { method: 'POST' }),
    onSuccess: () => {
      setNote(t('common.success'));
      void done();
    },
    onError: (err) => setNote(message(err)),
  });
  const probe = useMutation({
    mutationFn: (body: { provider?: string; model?: string }) =>
      apiFetch<{ results: Array<{ ok: boolean }> }>('/api/v1/ai/models/probe', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: ({ results }) => {
      setNote(
        t('models.probed', { ok: results.filter((r) => r.ok).length, total: results.length }),
      );
      void done();
    },
    onError: (err) => setNote(message(err)),
  });
  const prune = useMutation({
    mutationFn: () => apiFetch('/api/v1/ai/models/retired', { method: 'DELETE' }),
    onSuccess: done,
    onError: (err) => setNote(message(err)),
  });
  const pin = useMutation({
    mutationFn: async (m: Model) => {
      const settings = await apiFetch<{ aiSmartModels?: Record<string, string> }>(
        '/api/v1/admin/settings',
      );
      await apiFetch('/api/v1/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          aiSmartModels: { ...settings.aiSmartModels, [m.provider]: m.modelId },
        }),
      });
    },
    onSuccess: () => {
      setNote(t('common.success'));
      void done();
    },
    onError: (err) => setNote(message(err)),
  });

  const busy = refresh.isPending || probe.isPending;
  return (
    <div className="kv-stack">
      {query.data && query.data.providers.length === 0 && <p role="alert">{t('models.noKeys')}</p>}
      <div className="kv-row">
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          disabled={busy}
          onClick={() => refresh.mutate()}
        >
          {t('models.refresh')}
        </button>
        <button
          type="button"
          className="kv-btn kv-btn-primary"
          disabled={busy}
          onClick={() => probe.mutate({})}
        >
          {probe.isPending ? t('models.testing') : t('models.findLive')}
        </button>
        <button type="button" className="kv-btn kv-btn-secondary" onClick={() => prune.mutate()}>
          {t('models.prune')}
        </button>
      </div>
      {note && (
        <p className="kv-tag" role="status">
          {note}
        </p>
      )}
      {query.isLoading ? (
        <Skeleton rows={5} />
      ) : query.data?.items.length === 0 ? (
        <p className="kv-muted">{t('models.empty')}</p>
      ) : (
        query.data?.items.map((m) => (
          <article key={m._id} className="kv-card">
            <div className="kv-row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ overflowWrap: 'anywhere' }}>{m.modelId}</strong>
              <span className={`kv-tag ${m.status === 'failing' ? 'kv-tag-mark' : ''}`}>
                {m.available ? t(`models.status.${m.status ?? 'untested'}`) : t('models.retired')}
              </span>
            </div>
            <div className="kv-muted">
              {m.provider} · {t('models.firstSeen')} {when(m.firstSeenAt, i18n.language)}
            </div>
            {m.lastError && (
              <div style={{ color: 'var(--kv-mark)', overflowWrap: 'anywhere' }}>{m.lastError}</div>
            )}
            {m.available && (
              <div className="kv-row">
                <button
                  type="button"
                  className="kv-btn kv-btn-secondary"
                  disabled={busy}
                  onClick={() => probe.mutate({ provider: m.provider, model: m.modelId })}
                >
                  {t('models.test')}
                </button>
                <button
                  type="button"
                  className="kv-btn kv-btn-secondary"
                  onClick={() => pin.mutate(m)}
                >
                  {t('models.useThis')}
                </button>
              </div>
            )}
          </article>
        ))
      )}
    </div>
  );
}

interface Report {
  scanned: number;
  totalBytes: number;
  expired: number;
  expiredBytes: number;
  deleted: number;
  failed: number;
  dryRun: boolean;
}

export function StoragePanel() {
  const { t } = useTranslation();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const run = useMutation({
    mutationFn: (dryRun: boolean) =>
      apiFetch<Report>('/api/v1/system/storage/cleanup', {
        method: 'POST',
        body: JSON.stringify({ dryRun }),
      }),
    onSuccess: (data) => {
      setError('');
      setReport(data);
    },
    onError: (err) => setError(message(err)),
  });

  return (
    <div className="kv-stack">
      <p className="kv-muted">{t('storage.hint')}</p>
      <div className="kv-row">
        <button
          type="button"
          className="kv-btn kv-btn-secondary"
          disabled={run.isPending}
          onClick={() => run.mutate(true)}
        >
          {t('storage.preview')}
        </button>
        <button
          type="button"
          className="kv-btn kv-btn-mark"
          disabled={run.isPending || !report?.dryRun || report.expired === 0}
          onClick={() => {
            if (window.confirm(t('storage.confirm', { count: report?.expired ?? 0 }))) {
              run.mutate(false);
            }
          }}
        >
          {t('storage.delete')}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {report && (
        <div className="kv-grid">
          {[
            ['scanned', `${report.scanned} · ${megabytes(report.totalBytes)}`],
            ['expired', `${report.expired} · ${megabytes(report.expiredBytes)}`],
            ['deleted', String(report.deleted)],
            ['failed', String(report.failed)],
          ].map(([key, value]) => (
            <div key={key} className="kv-card">
              <strong>{value}</strong>
              <div className="kv-muted">{t(`storage.${key}`)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const SETTING_FIELDS = [
  ['aiDailyRealLimit', 1, 5000],
  ['aiDailyDemoLimit', 1, 5000],
  ['minAttendancePercent', 0, 100],
] as const;

export function SettingsPanel() {
  const { t } = useTranslation();
  const [note, setNote] = useState('');
  const query = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: () => apiFetch<Record<string, number | string>>('/api/v1/admin/settings'),
  });

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    try {
      await apiFetch('/api/v1/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...Object.fromEntries(SETTING_FIELDS.map(([name]) => [name, Number(form.get(name))])),
          aiPrimaryProvider: form.get('aiPrimaryProvider'),
        }),
      });
      setNote(t('settings.saved'));
    } catch (err) {
      setNote(message(err));
    }
  };

  if (!query.data) return <Skeleton rows={4} />;
  return (
    <form className="kv-stack" style={{ maxWidth: 420 }} onSubmit={(e) => void save(e)}>
      {SETTING_FIELDS.map(([name, min, max]) => (
        <label key={name}>
          <strong>{t(`adminSettings.${name}`)}</strong>
          <input
            className="kv-input"
            type="number"
            name={name}
            min={min}
            max={max}
            required
            defaultValue={query.data[name]}
          />
        </label>
      ))}
      <label>
        <strong>{t('adminSettings.aiPrimaryProvider')}</strong>
        <select
          className="kv-input"
          name="aiPrimaryProvider"
          defaultValue={query.data.aiPrimaryProvider}
        >
          <option value="groq">Groq</option>
          <option value="gemini">Gemini</option>
        </select>
      </label>
      <button type="submit" className="kv-btn kv-btn-primary">
        {t('common.save')}
      </button>
      {note && (
        <p className="kv-tag" role="status">
          {note}
        </p>
      )}
    </form>
  );
}

interface FlaggedPost {
  _id: string;
  reason: string;
  postId: { _id: string; content: string } | null;
  reporterId: { name: string } | null;
}

export function ReportsPanel() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['admin', 'reports'],
    queryFn: () => apiFetch<{ items: FlaggedPost[] }>('/api/v1/admin/reports'),
  });
  const act = useMutation({
    mutationFn: ({ path, method }: { path: string; method: string }) => apiFetch(path, { method }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
  if (query.isLoading) return <Skeleton rows={3} />;
  if (!query.data?.items.length) return <p className="kv-muted">{t('reports.empty')}</p>;
  return (
    <div className="kv-stack">
      {query.data.items.map((r) => (
        <article key={r._id} className="kv-card">
          <p>{r.postId?.content ?? '—'}</p>
          <p className="kv-muted">
            {r.reporterId?.name}: {r.reason}
          </p>
          <div className="kv-row">
            <button
              type="button"
              className="kv-btn kv-btn-mark"
              disabled={!r.postId}
              onClick={() =>
                act.mutate({ path: `/api/v1/community/posts/${r.postId!._id}`, method: 'DELETE' })
              }
            >
              {t('community.delete')}
            </button>
            <button
              type="button"
              className="kv-btn kv-btn-secondary"
              onClick={() =>
                act.mutate({
                  path: `/api/v1/community/reports/${r._id}/dismiss`,
                  method: 'POST',
                })
              }
            >
              {t('reports.dismiss')}
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
