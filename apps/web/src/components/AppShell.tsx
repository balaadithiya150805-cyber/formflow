import { useEffect, useState, type ReactNode } from 'react';
import { CheckSquare, CreditCard, FileCode2, FilePlus2, FileText, Inbox, LayoutGrid, LogOut, Palette, Shield, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useBranding } from '../branding/BrandingContext';

const UI_LANGUAGES = [
  { code: 'en', label: 'EN' },
  { code: 'ta', label: 'தமிழ்' },
  { code: 'hi', label: 'हिन्दी' },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { branding } = useBranding();
  const location = useLocation();
  const [fontScale, setFontScale] = useState<'sm' | 'base' | 'lg'>('base');

  const hasCustomLogo = Boolean(branding?.customBrandingEnabled && branding?.logoUrl);
  const orgDisplayName = branding?.customBrandingEnabled ? branding.displayName : null;

  useEffect(() => {
    document.documentElement.lang = i18n.language || 'en';
  }, [i18n.language]);

  const scaleClass =
    fontScale === 'sm' ? 'text-sm' : fontScale === 'lg' ? 'text-lg' : 'text-base';

  const navItems =
    user?.role === 'super_admin'
      ? [{ to: '/super-admin', label: t('nav.superAdmin'), icon: Shield }]
      : [
          ...(user?.role === 'tenant_admin'
            ? [
                { to: '/hub', label: t('nav.schemaHub'), icon: FileCode2 },
                { to: '/studio', label: t('nav.studio'), icon: LayoutGrid },
                { to: '/admin/build-json', label: t('nav.buildJson'), icon: FilePlus2 },
                { to: '/admin/upload-package', label: t('nav.uploadPackage'), icon: Upload },
                { to: '/admin/billing', label: t('nav.billing'), icon: CreditCard },
                { to: '/admin/branding', label: t('nav.branding'), icon: Palette },
              ]
            : []),
          ...(user?.role === 'officer' || user?.role === 'tenant_admin'
            ? [{ to: '/inbox', label: t('nav.inbox'), icon: CheckSquare }]
            : []),
          { to: '/forms', label: t('nav.forms'), icon: FileText },
          { to: '/submissions', label: t('nav.submissions'), icon: Inbox },
        ];

  const activeNav = navItems.find((item) => location.pathname.startsWith(item.to));

  return (
    <div className={`flex min-h-screen bg-[#F5F5FC] text-[#151A33] ${scaleClass}`}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-[#5B3FD6] focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t('app.skipToContent')}
      </a>

      {user ? (
        <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-[#D5DBEC] bg-white md:flex">
          <div>
            <div className="flex flex-col items-center justify-center overflow-hidden border-b border-[#D5DBEC] px-4 py-3 text-center">
              {hasCustomLogo ? (
                <>
                  <img
                    src={branding!.logoUrl!}
                    alt={orgDisplayName ?? 'Organisation logo'}
                    className="mx-auto h-14 w-auto max-w-full rounded-lg object-contain"
                  />
                  <span className="mt-2 truncate text-sm font-bold text-[#151A33]">
                    {orgDisplayName}
                  </span>
                </>
              ) : (
                <img
                  src="/formflowlogo.png"
                  alt="FormFlow"
                  className="mx-auto h-24 w-auto max-w-full scale-110 object-contain"
                />
              )}
            </div>

            <nav aria-label="Primary" className="p-3">
              <ul className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname.startsWith(item.to);
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        aria-current={active ? 'page' : undefined}
                        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                          active
                            ? 'border-l-[3px] border-l-[#5B3FD6] bg-[#ECE9FF] font-semibold text-[#3B23A8]'
                            : 'font-medium text-[#4A5473] hover:bg-[#F5F5FC] hover:text-[#151A33]'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>

          <div className="border-t border-[#D5DBEC] p-3">
            <div className="mb-2.5 rounded-lg border border-[#D5DBEC] bg-[#F2F4FB] px-3 py-2">
              <div className="truncate text-xs font-semibold text-[#151A33]">
                {user.displayName || user.email}
              </div>
              <div className="mt-0.5 font-mono text-[11px] font-semibold uppercase text-[#626C8C]">
                {user.role.replace('_', ' ')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#D5DBEC] bg-white px-3 text-xs font-semibold text-[#151A33] transition-colors hover:bg-[#F5F5FC]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('app.logout')}</span>
            </button>
            <div className="mt-2 text-center text-[11px] text-[#626C8C]">
              {branding?.footerText || t('branding.poweredBy')}
            </div>
          </div>
        </aside>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-[#D5DBEC] bg-white">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2.5">
              {!user ? (
                <img
                  src="/formflowlogo.png"
                  alt="FormFlow"
                  className="h-12 w-auto object-contain"
                />
              ) : (
                <>
                  <img
                    src="/formflowlogo.png"
                    alt="FormFlow"
                    className="h-12 w-auto object-contain md:hidden"
                  />
                  <span className="text-sm font-semibold text-[#151A33]">
                    {activeNav?.label ?? t('app.title')}
                  </span>
                  {user.tenantCode ? (
                    <span className="rounded bg-[#ECE9FF] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#3B23A8]">
                      {user.tenantCode}
                    </span>
                  ) : null}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div
                className="flex items-center rounded-full border border-[#D5DBEC] bg-[#F5F5FC] p-0.5 text-xs"
                role="group"
                aria-label={t('app.languageLabel')}
              >
                {UI_LANGUAGES.map((lang) => {
                  const active = (i18n.language || 'en') === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      aria-pressed={active}
                      onClick={() => void i18n.changeLanguage(lang.code)}
                      className={`rounded-full px-2.5 py-1 font-medium transition-colors ${
                        active
                          ? 'bg-[#5B3FD6] font-semibold text-white'
                          : 'text-[#4A5473] hover:text-[#151A33]'
                      }`}
                    >
                      {lang.label}
                    </button>
                  );
                })}
              </div>

              <div
                className="flex items-center overflow-hidden rounded-lg border border-[#D5DBEC] bg-white text-xs"
                role="group"
                aria-label="Text size"
              >
                <button
                  type="button"
                  onClick={() => setFontScale('sm')}
                  className="px-2 py-1 text-[#4A5473] hover:bg-[#F5F5FC]"
                >
                  {t('app.textSmaller')}
                </button>
                <button
                  type="button"
                  onClick={() => setFontScale('base')}
                  className="border-x border-[#D5DBEC] px-2 py-1 text-[#4A5473] hover:bg-[#F5F5FC]"
                >
                  {t('app.textReset')}
                </button>
                <button
                  type="button"
                  onClick={() => setFontScale('lg')}
                  className="px-2 py-1 text-[#4A5473] hover:bg-[#F5F5FC]"
                >
                  {t('app.textLarger')}
                </button>
              </div>

              {user ? (
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DBEC] bg-white px-2.5 py-1 text-xs font-semibold text-[#151A33] hover:bg-[#F5F5FC] md:hidden"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('app.logout')}</span>
                </button>
              ) : null}
            </div>
          </div>

          {user ? (
            <nav aria-label="Mobile" className="border-t border-[#D5DBEC] px-4 py-2 md:hidden">
              <ul className="flex flex-wrap gap-1.5">
                {navItems.map((item) => {
                  const active = location.pathname.startsWith(item.to);
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        className={`inline-block rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          active
                            ? 'bg-[#ECE9FF] text-[#3B23A8]'
                            : 'text-[#4A5473] hover:bg-[#F5F5FC]'
                        }`}
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          ) : null}
        </header>

        <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
