import { useState, type FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiClientError } from '../lib/api';

export function LoginPage() {
  const { t } = useTranslation();
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [tenantCode, setTenantCode] = useState(searchParams.get('tenant') || 'alpha');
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
    <div className="mx-auto mt-6 max-w-md rounded-xl border border-[#D5DBEC] bg-white p-8 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
      <picture className="mx-auto mb-4 block">
        <source srcSet="/formflowlogo.png" media="(prefers-reduced-motion: reduce)" />
        <img
          src="/flowlogo.gif"
          alt="FormFlow"
          className="mx-auto h-36 w-auto max-w-full object-contain"
        />
      </picture>

      <h1 className="text-center text-sm font-medium text-[#4A5473]">{t('auth.subheading')}</h1>

      {error ? (
        <div
          className="mt-4 flex items-start gap-2 rounded-lg border border-[#C2272E]/40 bg-[#FDECEC] p-3 text-sm font-medium text-[#8F1D1D]"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
        <div>
          <label htmlFor="tenantCode" className="block text-sm font-semibold text-[#151A33]">
            {t('auth.tenantCode')}
          </label>
          <input
            id="tenantCode"
            type="text"
            required
            value={tenantCode}
            onChange={(e) => setTenantCode(e.target.value)}
            className="mt-1.5 w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-semibold text-[#151A33]">
            {t('auth.email')}
          </label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-semibold text-[#151A33]">
            {t('auth.password')}
          </label>
          <input
            id="password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 w-full px-3 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="h-10 w-full rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#3B23A8] disabled:opacity-60"
        >
          {submitting ? t('auth.signingIn') : t('auth.submit')}
        </button>
      </form>

      <div className="mt-5 border-t border-[#D5DBEC] pt-4 text-center text-sm">
        <Link
          to="/pricing"
          className="font-semibold text-[#5B3FD6] hover:text-[#3B23A8] hover:underline"
        >
          {t('auth.viewPlansLink')}
        </Link>
      </div>
    </div>
  );
}
