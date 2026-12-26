import { useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isInstalledApp } from '../lib/pwaNative.js';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /** Set on login forms, where the saved-password suggestion should keep working. */
  allowAutofill?: boolean;
};

export function PasswordInput({ allowAutofill = false, className, ...rest }: Props) {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  // In the installed app a real password field would bring up Chrome's autofill bar,
  // so the characters are masked with CSS instead.
  const masked = !allowAutofill && isInstalledApp();

  return (
    <div className="kv-password">
      <input
        {...rest}
        className={`${className ?? 'kv-input'}${masked && !show ? ' kv-masked' : ''}`}
        type={masked || show ? 'text' : 'password'}
        autoComplete={masked ? 'off' : rest.autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        {...(masked ? { 'data-autofill': 'allow' } : {})}
      />
      <button
        type="button"
        className="kv-password-toggle"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? t('password.hide') : t('password.show')}
        aria-pressed={show}
      >
        {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}
