import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isInstalledApp } from '../lib/pwaNative.js';
import { DoorLoader } from './DoorLoader.js';

const TRIGGER = 80;
const BLOCKED = 'textarea, input, select, [role="dialog"], dialog, .kv-no-pull';

/** Installed app only: the browser's own refresh is replaced by the themed one. */
export function PullToRefresh() {
  const { t } = useTranslation();
  const [distance, setDistance] = useState(0);
  const [reloading, setReloading] = useState(false);
  const start = useRef<number | null>(null);
  const pulled = useRef(0);

  useEffect(() => {
    if (!isInstalledApp()) return;
    const onStart = (e: TouchEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      start.current =
        e.touches.length === 1 && window.scrollY <= 0 && !target?.closest(BLOCKED)
          ? e.touches[0]!.clientY
          : null;
      pulled.current = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (start.current === null) return;
      const delta = e.touches[0]!.clientY - start.current;
      pulled.current = delta > 0 && window.scrollY <= 0 ? Math.min(delta / 2, TRIGGER * 1.4) : 0;
      setDistance(pulled.current);
    };
    const onEnd = () => {
      if (start.current === null) return;
      start.current = null;
      if (pulled.current >= TRIGGER) {
        setReloading(true);
        window.setTimeout(() => window.location.reload(), 450);
      } else {
        setDistance(0);
      }
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  if (!reloading && distance <= 4) return null;
  return (
    <div
      className="kv-pull"
      style={{ transform: `translate(-50%, ${reloading ? TRIGGER : distance}px)` }}
    >
      <DoorLoader
        label={
          reloading ? t('pwa.refreshing') : distance >= TRIGGER ? t('pwa.release') : t('pwa.pull')
        }
      />
    </div>
  );
}
