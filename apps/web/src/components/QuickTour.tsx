import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Calendar, MessageSquare, Menu, Sparkles, type LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/authContext.js';
import { TOUR_REPLAY_EVENT } from '../lib/quickTour.js';

const STEPS: Array<{ id: string; to: string; icon: LucideIcon }> = [
  { id: 'home', to: '/', icon: Calendar },
  { id: 'discover', to: '/discover', icon: BookOpen },
  { id: 'tutor', to: '/tutor', icon: Sparkles },
  { id: 'community', to: '/community', icon: MessageSquare },
  { id: 'more', to: '/', icon: Menu },
];

const key = (userId: string) => `kv_tour_done:${userId}`;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** The visible element for a step: the sidebar link on desktop, the tab bar item on phones. */
function findTarget(id: string): Box | null {
  for (const el of document.querySelectorAll(`[data-tour="${id}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return r;
  }
  return null;
}

export function QuickTour() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState<number | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const userId = user && !user.mustChangePassword ? user.id : null;

  useEffect(() => {
    if (!userId) {
      setStep(null);
      return;
    }
    try {
      if (!window.localStorage.getItem(key(userId))) setStep(0);
    } catch {
      // Without storage the tour would reopen on every visit, so it stays closed.
    }
    const replay = () => setStep(0);
    window.addEventListener(TOUR_REPLAY_EVENT, replay);
    return () => window.removeEventListener(TOUR_REPLAY_EVENT, replay);
  }, [userId]);

  const finish = useCallback(() => {
    if (userId) {
      try {
        window.localStorage.setItem(key(userId), '1');
      } catch {
        // ignore
      }
    }
    setStep(null);
    // Always end on Home, wherever the last step was.
    navigate('/', { replace: true });
  }, [navigate, userId]);

  useEffect(() => {
    if (step === null) return;
    const current = STEPS[step]!;
    navigate(current.to, { replace: true });
    const place = () => setBox(findTarget(current.id));
    const timer = window.setTimeout(place, 250);
    window.addEventListener('resize', place);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', place);
      window.removeEventListener('keydown', onKey);
    };
  }, [step, navigate, finish]);

  if (step === null || !userId) return null;
  const current = STEPS[step]!;
  const Icon = current.icon;
  const last = step === STEPS.length - 1;

  return (
    <div className="kv-tour" role="dialog" aria-modal="true" aria-labelledby="kv-tour-title">
      <div
        className="kv-tour-spot"
        style={
          box
            ? { top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 }
            : { top: '50%', left: '50%', width: 0, height: 0 }
        }
      />
      <div className="kv-tour-card">
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
          <Icon size={20} aria-hidden="true" />
          <h2 id="kv-tour-title" style={{ margin: 0, fontSize: '1.15rem' }}>
            {t(`tour.${current.id}.title`)}
          </h2>
        </div>
        <p style={{ margin: '0.5rem 0' }}>{t(`tour.${current.id}.body`)}</p>
        <div className="kv-tour-dots" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s.id} className={i === step ? 'is-active' : ''} />
          ))}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'space-between' }}>
          <button type="button" className="kv-btn kv-btn-secondary" onClick={finish}>
            {t('tour.skip')}
          </button>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            {step > 0 && (
              <button
                type="button"
                className="kv-btn kv-btn-secondary"
                onClick={() => setStep(step - 1)}
              >
                {t('tour.back')}
              </button>
            )}
            <button
              type="button"
              className="kv-btn kv-btn-primary"
              onClick={() => (last ? finish() : setStep(step + 1))}
            >
              {last ? t('tour.done') : t('tour.next')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
