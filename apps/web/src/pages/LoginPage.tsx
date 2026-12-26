import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiClientError } from '../lib/api';

export function LoginPage() {
  const { t } = useTranslation();
  const { login } = useAuth();
  const navigate = useNavigate();

  const [tenantCode, setTenantCode] = useState('alpha');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login({ tenantCode: tenantCode.trim(), email: email.trim(), password });
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setError(t('auth.invalidCredentials'));
      } else {
        setError(err instanceof Error ? err.message : t('app.errorFallback'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md border border-border bg-bg p-6">
      <h1 className="text-lg font-semibold text-primary">{t('auth.heading')}</h1>
      <p className="mt-1 text-sm text-text-muted">{t('auth.subheading')}</p>

      {error ? (
        <div className="mt-4 border border-error bg-bg p-3 text-sm text-error" role="alert">
          {error}
        </div>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
        <div>
          <label htmlFor="tenantCode" className="block text-sm font-medium text-text">
            {t('auth.tenantCode')}
          </label>
          <input
            id="tenantCode"
            type="text"
            required
            value={tenantCode}
            onChange={(e) => setTenantCode(e.target.value)}
            className="mt-1 w-full border border-border bg-bg px-3 py-2 text-sm text-text"
          />
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-text">
            {t('auth.email')}
          </label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full border border-border bg-bg px-3 py-2 text-sm text-text"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-medium text-text">
            {t('auth.password')}
          </label>
          <input
            id="password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full border border-border bg-bg px-3 py-2 text-sm text-text"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90 disabled:opacity-60"
        >
          {submitting ? t('auth.signingIn') : t('auth.submit')}
        </button>
      </form>
    </div>
  );
}
