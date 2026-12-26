import { useTranslation } from 'react-i18next';

/** The Vaayil (doorway) loader: the door swings open while something loads. */
export function DoorLoader({
  label,
  size = 'md',
  compact = false,
}: {
  label?: string;
  size?: 'sm' | 'md';
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const wrapClass = compact ? 'kv-door-wrap kv-door-wrap-compact' : 'kv-door-wrap';
  const doorClass = size === 'sm' ? 'kv-door kv-door-sm' : 'kv-door';
  return (
    <div className={wrapClass} role="status">
      <div className={doorClass} aria-hidden="true">
        <span className="kv-door-leaf" />
      </div>
      <span className="kv-door-label kv-muted">{label ?? t('common.loading')}</span>
    </div>
  );
}
