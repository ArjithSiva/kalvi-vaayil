export const TEXT_SIZES = [100, 112, 125] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

const SIZE_KEY = 'kv_text_size';
const MOTION_KEY = 'kv_reduce_motion';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function getTextSize(): TextSize {
  const saved = Number(read(SIZE_KEY));
  return TEXT_SIZES.find((s) => s === saved) ?? 100;
}

export function getReduceMotion(): boolean {
  return read(MOTION_KEY) === '1';
}

export function applyAccessibility(): void {
  const root = document.documentElement;
  root.style.fontSize = getTextSize() === 100 ? '' : `${getTextSize()}%`;
  if (getReduceMotion()) root.setAttribute('data-motion', 'reduce');
  else root.removeAttribute('data-motion');
}

export function saveAccessibility(size: TextSize, reduceMotion: boolean): void {
  try {
    window.localStorage.setItem(SIZE_KEY, String(size));
    window.localStorage.setItem(MOTION_KEY, reduceMotion ? '1' : '0');
  } catch {
    // Private mode: the choice simply lasts for this visit.
  }
  applyAccessibility();
}
