import { useState } from 'react';
import { Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { detectSimpleLang, translateText, useLanguageStatus } from '../lib/language.js';

export function TranslateToggle({
  text,
  onTranslated,
}: {
  text: string;
  onTranslated: (translated: string | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const statusQuery = useLanguageStatus();
  const [showingTranslated, setShowingTranslated] = useState(false);
  const [cachedTranslation, setCachedTranslation] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!statusQuery.data?.enabled || !statusQuery.data.translation || !text.trim()) {
    return null;
  }

  const handleToggle = async () => {
    setError(null);
    if (showingTranslated) {
      setShowingTranslated(false);
      onTranslated(null);
      return;
    }
    if (cachedTranslation) {
      setShowingTranslated(true);
      onTranslated(cachedTranslation);
      return;
    }
    setLoading(true);
    try {
      const sourceLang = detectSimpleLang(text);
      const uiLang = i18n.language === 'ta' ? 'ta' : 'en';
      const targetLang = sourceLang === uiLang ? (sourceLang === 'ta' ? 'en' : 'ta') : uiLang;
      const res = await translateText(text.slice(0, 2000), sourceLang, targetLang);
      setCachedTranslation(res.translatedText);
      setShowingTranslated(true);
      onTranslated(res.translatedText);
    } catch {
      setError(t('lang.translateError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
      <button
        type="button"
        className="kv-btn kv-btn-secondary"
        style={{ minHeight: 34, padding: '0 0.65rem', fontSize: '0.85rem' }}
        disabled={loading}
        onClick={() => void handleToggle()}
      >
        <Languages size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>
          {loading
            ? t('lang.translating')
            : showingTranslated
              ? t('lang.showOriginal')
              : t('lang.translate')}
        </span>
      </button>
      {error && (
        <span className="kv-tag kv-tag-mark" role="alert" style={{ fontSize: '0.8rem' }}>
          {error}
        </span>
      )}
    </span>
  );
}
