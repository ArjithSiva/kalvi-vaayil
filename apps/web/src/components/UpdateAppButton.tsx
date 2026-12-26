import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { updateInstalledApp } from '../lib/pwaNative.js';

export function UpdateAppButton({ className = 'kv-btn kv-btn-secondary' }: { className?: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'busy' | 'offline'>('idle');

  const run = async () => {
    setState('busy');
    if ((await updateInstalledApp()) === 'offline') setState('offline');
  };

  return (
    <button
      type="button"
      className={className}
      disabled={state === 'busy'}
      onClick={() => void run()}
    >
      <RefreshCw size={18} aria-hidden="true" />
      <span>
        {state === 'busy'
          ? t('pwa.updating')
          : state === 'offline'
            ? t('pwa.updateOffline')
            : t('pwa.update')}
      </span>
    </button>
  );
}
