import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface AnimatedContentProps {
  children: ReactNode;
  distance?: number;
  direction?: 'vertical' | 'horizontal';
  reverse?: boolean;
  durationMs?: number;
  delayMs?: number;
  initialOpacity?: number;
  scale?: number;
  threshold?: number;
  className?: string;
}

/**
 * Inspired by React Bits AnimatedContent + EduMind AI pageMotion easing.
 * GPU-composited (transform + opacity only) and respects prefers-reduced-motion.
 */
export function AnimatedContent({
  children,
  distance = 16,
  direction = 'vertical',
  reverse = false,
  durationMs = 320,
  delayMs = 0,
  initialOpacity = 0,
  scale = 1,
  threshold = 0.08,
  className,
}: AnimatedContentProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [threshold, visible]);

  const offset = reverse ? -distance : distance;
  const hiddenTransform =
    direction === 'horizontal'
      ? `translate3d(${offset}px, 0, 0) scale(${scale})`
      : `translate3d(0, ${offset}px, 0) scale(${scale})`;

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: visible ? 1 : initialOpacity,
        transform: visible ? 'translate3d(0, 0, 0) scale(1)' : hiddenTransform,
        transition: `opacity ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms, transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms`,
        willChange: visible ? 'auto' : 'opacity, transform',
      }}
    >
      {children}
    </div>
  );
}
