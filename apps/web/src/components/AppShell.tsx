import { useEffect, useState, type ReactNode } from 'react';
import { CheckSquare, FileCode2, FileText, Inbox, LayoutGrid, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

const UI_LANGUAGES = [
  { code: 'en', label: 'EN' },
  { code: 'ta', label: 'தமிழ்' },
  { code: 'hi', label: 'हिन्दी' },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const location = useLocation();
  const [fontScale, setFontScale] = useState<'sm' | 'base' | 'lg'>('base');

  useEffect(() => {
    document.documentElement.lang = i18n.language || 'en';
  }, [i18n.language]);

  const scaleClass =
    fontScale === 'sm' ? 'text-sm' : fontScale === 'lg' ? 'text-lg' : 'text-base';

  const navItems = [
    ...(user?.role === 'tenant_admin'
      ? [
          { to: '/hub', label: t('nav.schemaHub'), icon: FileCode2 },
          { to: '/studio', label: t('nav.studio'), icon: LayoutGrid },
        ]
      : []),
    ...(user?.role === 'officer' || user?.role === 'tenant_admin'
      ? [{ to: '/inbox', label: t('nav.inbox'), icon: CheckSquare }]
      : []),
    { to: '/forms', label: t('nav.forms'), icon: FileText },
    { to: '/submissions', label: t('nav.submissions'), icon: Inbox },
  ];

  return (
    <div className={`min-h-screen bg-bg text-text ${scaleClass}`}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-primary focus:px-3 focus:py-2 focus:text-white"
      >
        {t('app.skipToContent')}
      </a>

      <header className="border-b border-border bg-primary text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="text-base font-semibold tracking-tight">{t('app.title')}</span>
            {user?.tenantCode ? (
              <span className="border border-white/30 px-2 py-0.5 text-xs uppercase">
                {user.tenantCode}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-3">
            <div
              className="flex items-center border border-white/30 text-xs"
              role="group"
              aria-label={t('app.languageLabel')}
            >
              {UI_LANGUAGES.map((lang, idx) => {
                const active = (i18n.language || 'en') === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void i18n.changeLanguage(lang.code)}
                    className={`px-2 py-1 hover:bg-white/10 ${
                      idx > 0 ? 'border-l border-white/30' : ''
                    } ${active ? 'bg-white/20 font-semibold' : ''}`}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center border border-white/30 text-xs" role="group" aria-label="Text size">
              <button
                type="button"
                onClick={() => setFontScale('sm')}
                className="px-2 py-1 hover:bg-white/10"
              >
                {t('app.textSmaller')}
              </button>
              <button
                type="button"
                onClick={() => setFontScale('base')}
                className="border-x border-white/30 px-2 py-1 hover:bg-white/10"
              >
                {t('app.textReset')}
              </button>
              <button
                type="button"
                onClick={() => setFontScale('lg')}
                className="px-2 py-1 hover:bg-white/10"
              >
                {t('app.textLarger')}
              </button>
            </div>

            {user ? (
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex items-center gap-1.5 border border-white/30 px-3 py-1 text-xs font-medium hover:bg-white/10"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('app.logout')}</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-6xl gap-6 px-4 py-6">
        {user ? (
          <nav aria-label="Primary" className="w-52 shrink-0">
            <ul className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = location.pathname.startsWith(item.to);
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      className={`flex items-center gap-2 border px-3 py-2 text-sm font-medium ${
                        active
                          ? 'border-primary bg-surface text-primary'
                          : 'border-transparent text-text hover:border-border hover:bg-surface'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}

        <main id="main-content" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
