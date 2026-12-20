import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

export function IosInstallDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      style={{
        background: 'var(--kv-surface)',
        color: 'var(--kv-ink)',
        border: '2px solid var(--kv-accent)',
        borderRadius: 'var(--kv-radius-md)',
        padding: '1.5rem',
        maxWidth: 'min(92vw, 420px)',
        width: '100%',
      }}
    >
      <h2 style={{ marginTop: 0, color: 'var(--kv-accent)' }}>{t('pwa.iosTitle')}</h2>
      <ol
        style={{
          paddingLeft: '1.25rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.6rem',
          lineHeight: 1.5,
        }}
      >
        <li>{t('pwa.iosStep1')}</li>
        <li>{t('pwa.iosStep2')}</li>
        <li>{t('pwa.iosStep3')}</li>
      </ol>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
        <button type="button" className="kv-btn kv-btn-primary" onClick={onClose}>
          {t('common.ok')}
        </button>
      </div>
    </dialog>
  );
}
