import { useTranslation } from 'react-i18next';

/** The Vaayil (doorway) loader: the door swings open while something loads. */
export function DoorLoader({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <div className="kv-door-wrap" role="status">
      <div className="kv-door" aria-hidden="true">
        <span className="kv-door-leaf" />
      </div>
      <span className="kv-muted">{label ?? t('common.loading')}</span>
    </div>
  );
}
