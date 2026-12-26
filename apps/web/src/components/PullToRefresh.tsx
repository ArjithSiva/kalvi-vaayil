import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isInstalledApp } from '../lib/pwaNative.js';
import { DoorLoader } from './DoorLoader.js';

const TRIGGER = 80;
const MAX_PULL = 112;
const MIN_RELOAD_MS = 500;
const BLOCKED = 'textarea, input, select, [role="dialog"], dialog, .kv-no-pull';

/** Installed app only: the browser's own refresh is replaced by the themed one. */
export function PullToRefresh() {
  const { t } = useTranslation();
  const [distance, setDistance] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [reloading, setReloading] = useState(false);
  const start = useRef<number | null>(null);
  const pulled = useRef(0);
  const reloadTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!isInstalledApp()) return;
    const onStart = (e: TouchEvent) => {
      if (reloading) return;
      const target = e.target instanceof Element ? e.target : null;
      const allowed = e.touches.length === 1 && window.scrollY <= 0 && !target?.closest(BLOCKED);
      start.current = allowed ? e.touches[0]!.clientY : null;
      pulled.current = 0;
      setDragging(allowed);
    };
    const onMove = (e: TouchEvent) => {
      if (start.current === null || reloading) return;
      const delta = e.touches[0]!.clientY - start.current;
      pulled.current = delta > 0 && window.scrollY <= 0 ? Math.min(delta / 2, MAX_PULL) : 0;
      setDistance(pulled.current);
    };
    const onEnd = () => {
      if (start.current === null) return;
      start.current = null;
      setDragging(false);
      if (pulled.current >= TRIGGER) {
        setReloading(true);
        setDistance(TRIGGER);
        reloadTimer.current = window.setTimeout(() => window.location.reload(), MIN_RELOAD_MS);
      } else {
        pulled.current = 0;
        setDistance(0);
      }
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      if (reloadTimer.current !== null) window.clearTimeout(reloadTimer.current);
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [reloading]);

  const visible = reloading || distance > 4;
  // Park cleanly below the sticky top bar + safe area while reloading; follow pull gently above.
  const progress = Math.min(1, (reloading ? TRIGGER : distance) / TRIGGER);
  const offsetY = reloading ? 0 : Math.round((progress - 1) * 20);
  const label = reloading
    ? t('pwa.refreshing')
    : distance >= TRIGGER
      ? t('pwa.release')
      : t('pwa.pull');

  return (
    <div
      className={`kv-pull${visible ? ' is-visible' : ''}${dragging ? ' is-dragging' : ''}`}
      aria-hidden={!visible}
      style={{
        transform: `translate(-50%, ${visible ? offsetY : -24}px)`,
        opacity: visible ? Math.max(0.2, progress) : 0,
      }}
    >
      <DoorLoader size="sm" compact label={label} />
    </div>
  );
}
