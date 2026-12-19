import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatedContent } from '../components/AnimatedContent.js';

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <AnimatedContent distance={12}>
      <div style={{ maxWidth: 520, margin: '3rem auto', textAlign: 'center' }}>
        <h1>{t('notFound.title')}</h1>
        <p className="kv-muted">{t('notFound.description')}</p>
        <Link to="/" viewTransition className="kv-btn kv-btn-primary">
          {t('notFound.actions.backHome')}
        </Link>
      </div>
    </AnimatedContent>
  );
}
