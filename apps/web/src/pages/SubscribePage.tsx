import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Lock,
  Palette,
  ReceiptText,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { ImageDropzone } from '../components/ImageDropzone';
import { ErrorState, LoadingState } from '../components/StateView';
import { apiFetch, ApiClientError } from '../lib/api';
import type { PublicPlan } from './PricingPage';

const COLOR_SWATCHES = ['#5B3FD6', '#0B7A8C', '#1D4ED8', '#0F766E', '#9333EA'];

function slugifyOrgCode(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

interface SubscribeResult {
  tenantCode: string;
  adminEmail: string;
  planCode: string;
  invoiceNumber: string;
  logoUrl?: string | null;
}

export function SubscribePage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const requestedPlan = searchParams.get('plan') ?? 'starter';

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['public-plans'],
    queryFn: () => apiFetch<{ items: PublicPlan[] }>('/api/v1/public/plans'),
  });

  const [selectedPlanCode, setSelectedPlanCode] = useState(requestedPlan);
  const [orgName, setOrgName] = useState('');
  const [tenantCode, setTenantCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'simulated_upi' | 'simulated_card' | 'free_tier'>('free_tier');

  // Branding state (Growth / Enterprise)
  const [tagline, setTagline] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#5B3FD6');
  const [footerText, setFooterText] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [loginCoverFile, setLoginCoverFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<SubscribeResult | null>(null);

  const selectedPlan = data?.items.find((p) => p.code === selectedPlanCode) ?? data?.items[0];
  const brandingUnlocked = Boolean(selectedPlan?.customBrandingEnabled);

  useEffect(() => {
    if (!selectedPlan) return;
    if (selectedPlan.priceMonthlyInr === 0) {
      setPaymentMethod('free_tier');
    } else if (paymentMethod === 'free_tier') {
      setPaymentMethod('simulated_upi');
    }
  }, [selectedPlan, paymentMethod]);

  useEffect(() => {
    if (!logoFile) {
      setLogoPreview(null);
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  useEffect(() => {
    if (!bannerFile) {
      setBannerPreview(null);
      return;
    }
    const url = URL.createObjectURL(bannerFile);
    setBannerPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [bannerFile]);

  function handleOrgNameChange(val: string) {
    setOrgName(val);
    if (!codeTouched) {
      setTenantCode(slugifyOrgCode(val));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedPlan) return;
    setSubmitError(null);
    setSubmitting(true);

    const hasBrandingPayload =
      brandingUnlocked &&
      Boolean(
        logoFile ||
          bannerFile ||
          loginCoverFile ||
          tagline.trim() ||
          footerText.trim() ||
          primaryColor !== '#5B3FD6',
      );

    try {
      let res: SubscribeResult;
      if (hasBrandingPayload) {
        const fd = new FormData();
        fd.append('orgName', orgName.trim());
        fd.append('tenantCode', tenantCode.trim().toLowerCase());
        fd.append('adminName', adminName.trim());
        fd.append('adminEmail', adminEmail.trim().toLowerCase());
        fd.append('adminPassword', adminPassword);
        fd.append('planCode', selectedPlan.code);
        fd.append(
          'paymentMethod',
          selectedPlan.priceMonthlyInr === 0 ? 'free_tier' : paymentMethod,
        );
        fd.append('billingCycle', 'monthly');
        fd.append('displayName', orgName.trim());
        if (tagline.trim()) fd.append('tagline', tagline.trim());
        if (primaryColor) fd.append('primaryColor', primaryColor);
        if (footerText.trim()) fd.append('footerText', footerText.trim());
        if (logoFile) fd.append('logo', logoFile);
        if (bannerFile) fd.append('banner', bannerFile);
        if (loginCoverFile) fd.append('loginCover', loginCoverFile);

        res = await apiFetch<SubscribeResult>('/api/v1/public/subscribe', {
          method: 'POST',
          body: fd,
        });
      } else {
        res = await apiFetch<SubscribeResult>('/api/v1/public/subscribe', {
          method: 'POST',
          body: JSON.stringify({
            orgName: orgName.trim(),
            tenantCode: tenantCode.trim().toLowerCase(),
            adminName: adminName.trim(),
            adminEmail: adminEmail.trim().toLowerCase(),
            adminPassword,
            planCode: selectedPlan.code,
            paymentMethod: selectedPlan.priceMonthlyInr === 0 ? 'free_tier' : paymentMethod,
            billingCycle: 'monthly',
          }),
        });
      }
      setReceipt(res);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
      } else {
        setSubmitError(err instanceof Error ? err.message : t('app.errorFallback'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (isLoading) return <LoadingState />;
  if (error || !data || !selectedPlan) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : t('app.errorFallback')}
        onRetry={() => void refetch()}
      />
    );
  }

  if (receipt) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-[#D5DBEC] bg-white p-8 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center gap-3 text-[#0A5C40]">
          {receipt.logoUrl ? (
            <img
              src={receipt.logoUrl}
              alt={orgName}
              className="h-12 w-12 rounded-lg border border-[#D5DBEC] bg-white object-contain p-1"
            />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E1F7EE]">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
          )}
          <div>
            <h1 className="text-xl font-bold text-[#151A33]">{t('subscribe.welcomeTitle')}</h1>
            <p className="text-sm text-[#4A5473]">{t('subscribe.welcomeSubtitle')}</p>
          </div>
        </div>

        <dl className="mt-6 space-y-3 rounded-lg border border-[#D5DBEC] bg-[#F5F5FC] p-4 text-sm">
          <div className="flex items-center justify-between gap-4">
            <dt className="font-medium text-[#4A5473]">{t('subscribe.invoiceNumber')}</dt>
            <dd className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#151A33]">
              <ReceiptText className="h-4 w-4 text-[#5B3FD6]" aria-hidden="true" />
              {receipt.invoiceNumber}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="font-medium text-[#4A5473]">{t('subscribe.orgCode')}</dt>
            <dd className="font-mono font-semibold text-[#3B23A8]">{receipt.tenantCode}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="font-medium text-[#4A5473]">{t('subscribe.adminEmail')}</dt>
            <dd className="font-medium text-[#151A33]">{receipt.adminEmail}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="font-medium text-[#4A5473]">{t('subscribe.planSelected')}</dt>
            <dd className="rounded bg-[#ECE9FF] px-2 py-0.5 text-xs font-semibold uppercase text-[#3B23A8]">
              {receipt.planCode}
            </dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to={`/login?tenant=${encodeURIComponent(receipt.tenantCode)}`}
            className="inline-flex h-10 flex-1 items-center justify-center rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#3B23A8]"
          >
            {t('subscribe.goToLogin')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 py-2">
      <div>
        <Link
          to="/pricing"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#5B3FD6] hover:text-[#3B23A8]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('subscribe.backToPricing')}
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-[#151A33]">{t('subscribe.heading')}</h1>
        <p className="mt-1 text-sm text-[#4A5473]">{t('subscribe.subheading')}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-5 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)]"
        >
          {submitError ? (
            <div
              className="flex items-start gap-2 rounded-lg border border-[#C2272E]/40 bg-[#FDECEC] p-3 text-sm font-medium text-[#8F1D1D]"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="sub-plan" className="block text-sm font-semibold text-[#151A33]">
                {t('subscribe.planLabel')}
              </label>
              <select
                id="sub-plan"
                value={selectedPlan.code}
                onChange={(e) => setSelectedPlanCode(e.target.value)}
                className="mt-1.5 w-full px-3 py-2 text-sm"
              >
                {data.items.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name} — ₹{p.priceMonthlyInr.toLocaleString('en-IN')}/mo
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sub-org-name" className="block text-sm font-semibold text-[#151A33]">
                {t('subscribe.orgName')}
              </label>
              <input
                id="sub-org-name"
                type="text"
                required
                minLength={2}
                value={orgName}
                onChange={(e) => handleOrgNameChange(e.target.value)}
                placeholder="e.g., Civic Works Board"
                className="mt-1.5 w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sub-tenant-code" className="block text-sm font-semibold text-[#151A33]">
              {t('subscribe.orgCode')}
            </label>
            <input
              id="sub-tenant-code"
              type="text"
              required
              pattern="^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$"
              value={tenantCode}
              onChange={(e) => {
                setCodeTouched(true);
                setTenantCode(e.target.value.toLowerCase());
              }}
              placeholder="e.g., civic-works"
              className="mt-1.5 w-full px-3 py-2 font-mono text-sm"
            />
            <p className="mt-1 text-xs text-[#626C8C]">{t('subscribe.orgCodeHint')}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="sub-admin-name" className="block text-sm font-semibold text-[#151A33]">
                {t('subscribe.adminName')}
              </label>
              <input
                id="sub-admin-name"
                type="text"
                required
                minLength={2}
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                className="mt-1.5 w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="sub-admin-email" className="block text-sm font-semibold text-[#151A33]">
                {t('subscribe.adminEmail')}
              </label>
              <input
                id="sub-admin-email"
                type="email"
                required
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                className="mt-1.5 w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sub-admin-password" className="block text-sm font-semibold text-[#151A33]">
              {t('subscribe.adminPassword')}
            </label>
            <input
              id="sub-admin-password"
              type="password"
              required
              minLength={8}
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              className="mt-1.5 w-full px-3 py-2 text-sm"
            />
            <p className="mt-1 text-xs text-[#626C8C]">{t('subscribe.passwordHint')}</p>
          </div>

          {/* Organisation Branding & Identity */}
          <section className="space-y-4 rounded-xl border border-[#D5DBEC] bg-[#FCFCFF] p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette className="h-5 w-5 text-[#5B3FD6]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#151A33]">
                  {t('branding.subscribeSectionTitle')}
                </h2>
              </div>
              {!brandingUnlocked ? (
                <span className="inline-flex items-center gap-1 rounded bg-[#ECE9FF] px-2 py-0.5 text-xs font-semibold text-[#3B23A8]">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  Growth+
                </span>
              ) : null}
            </div>

            {brandingUnlocked ? (
              <div className="space-y-4">
                <ImageDropzone
                  id="sub-logo"
                  label={t('branding.logoLabel')}
                  hint={t('branding.logoHint')}
                  maxMb={2}
                  file={logoFile}
                  onFileSelect={setLogoFile}
                  aspectClass="h-16"
                />
                <ImageDropzone
                  id="sub-banner"
                  label={t('branding.bannerLabel')}
                  hint={t('branding.bannerHint')}
                  maxMb={5}
                  file={bannerFile}
                  onFileSelect={setBannerFile}
                  aspectClass="h-20"
                />
                <ImageDropzone
                  id="sub-cover"
                  label={t('branding.loginCoverLabel')}
                  hint={t('branding.loginCoverHint')}
                  maxMb={5}
                  file={loginCoverFile}
                  onFileSelect={setLoginCoverFile}
                  aspectClass="h-20"
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="sub-tagline" className="block text-sm font-semibold text-[#151A33]">
                      {t('branding.taglineLabel')}
                    </label>
                    <input
                      id="sub-tagline"
                      type="text"
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      placeholder={t('branding.taglinePlaceholder')}
                      className="mt-1.5 w-full px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="sub-footer" className="block text-sm font-semibold text-[#151A33]">
                      {t('branding.footerLabel')}
                    </label>
                    <input
                      id="sub-footer"
                      type="text"
                      value={footerText}
                      onChange={(e) => setFooterText(e.target.value)}
                      placeholder={t('branding.footerPlaceholder')}
                      className="mt-1.5 w-full px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="sub-primary-color" className="block text-sm font-semibold text-[#151A33]">
                    {t('branding.primaryColorLabel')}
                  </label>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                    <input
                      id="sub-primary-color"
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="h-9 w-12 cursor-pointer rounded border border-[#D5DBEC] bg-white p-0.5"
                    />
                    <span className="font-mono text-xs font-semibold text-[#4A5473]">
                      {primaryColor.toUpperCase()}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {COLOR_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Select color ${hex}`}
                          onClick={() => setPrimaryColor(hex)}
                          className={`h-6 w-6 rounded-full border-2 ${
                            primaryColor.toLowerCase() === hex.toLowerCase()
                              ? 'border-[#151A33] scale-110'
                              : 'border-white shadow-sm'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-[#D5D3F5] bg-[#F2F1FF] p-4 sm:flex-row sm:items-center">
                <div>
                  <div className="text-sm font-semibold text-[#151A33]">
                    {t('branding.starterLockedTitle')}
                  </div>
                  <p className="mt-0.5 text-xs text-[#4A5473]">
                    {t('branding.starterLockedDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPlanCode('growth')}
                  className="shrink-0 rounded-lg bg-[#5B3FD6] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B23A8]"
                >
                  {t('branding.switchToGrowthBtn')}
                </button>
              </div>
            )}
          </section>

          <fieldset className="rounded-lg border border-[#D5DBEC] bg-[#F5F5FC] p-4">
            <legend className="px-1 text-sm font-semibold text-[#151A33]">
              {t('subscribe.paymentHeading')}
            </legend>
            {selectedPlan.priceMonthlyInr === 0 ? (
              <p className="text-sm text-[#4A5473]">{t('subscribe.freeActivationNote')}</p>
            ) : (
              <div className="mt-2 space-y-2">
                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[#151A33]">
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="simulated_upi"
                    checked={paymentMethod === 'simulated_upi'}
                    onChange={() => setPaymentMethod('simulated_upi')}
                  />
                  <span>{t('subscribe.payUpi')}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[#151A33]">
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="simulated_card"
                    checked={paymentMethod === 'simulated_card'}
                    onChange={() => setPaymentMethod('simulated_card')}
                  />
                  <span>{t('subscribe.payCard')}</span>
                </label>
                <p className="pt-1 text-xs text-[#626C8C]">{t('subscribe.simulatedNote')}</p>
              </div>
            )}
          </fieldset>

          <button
            type="submit"
            disabled={submitting}
            className="h-10 w-full rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#3B23A8] disabled:opacity-60"
          >
            {submitting
              ? t('subscribe.creating')
              : selectedPlan.priceMonthlyInr === 0
                ? t('subscribe.activateFree')
                : t('subscribe.completeCheckout', {
                    amount: `₹${selectedPlan.priceMonthlyInr.toLocaleString('en-IN')}`,
                  })}
          </button>
        </form>

        <aside className="h-fit space-y-5">
          {/* Live Portal Preview */}
          {brandingUnlocked ? (
            <div className="rounded-xl border border-[#D5DBEC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
              <h2 className="text-sm font-bold text-[#151A33]">{t('branding.livePreview')}</h2>
              <div className="mt-3 overflow-hidden rounded-xl border border-[#D5DBEC] bg-[#F5F5FC]">
                <div
                  className="relative flex min-h-[110px] items-end p-4"
                  style={{
                    backgroundColor: primaryColor,
                    backgroundImage: bannerPreview ? `url(${bannerPreview})` : undefined,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }}
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/40 to-black/15" />
                  <div className="relative z-10 flex items-center gap-3">
                    {logoPreview ? (
                      <img
                        src={logoPreview}
                        alt="Live preview logo"
                        className="h-10 w-10 rounded-lg border border-white/30 bg-white object-contain p-1"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/90 text-xs font-bold text-[#151A33]">
                        {(orgName || 'FF').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="text-white">
                      <div className="text-sm font-bold leading-tight">
                        {orgName || t('branding.previewOrgFallback')}
                      </div>
                      <div className="text-xs text-white/90">
                        {tagline || t('branding.previewTaglineFallback')}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="border-t border-[#D5DBEC] bg-white px-4 py-2 text-[11px] text-[#626C8C]">
                  {footerText || t('branding.poweredBy')}
                </div>
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
            <h2 className="text-base font-bold text-[#151A33]">{t('subscribe.orderSummary')}</h2>
            <div className="mt-4 border-b border-[#D5DBEC] pb-4">
              <div className="text-lg font-bold text-[#3B23A8]">{selectedPlan.name}</div>
              <p className="mt-1 text-xs text-[#4A5473]">{selectedPlan.description}</p>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-2xl font-bold text-[#151A33]">
                  ₹{selectedPlan.priceMonthlyInr.toLocaleString('en-IN')}
                </span>
                <span className="text-xs text-[#4A5473]">{t('pricing.perMonth')}</span>
              </div>
            </div>

            <ul className="mt-4 space-y-2.5 text-sm text-[#151A33]">
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A54]" aria-hidden="true" />
                <span>
                  {selectedPlan.maxForms === -1
                    ? t('pricing.unlimited')
                    : t('pricing.upToForms', { count: selectedPlan.maxForms })}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A54]" aria-hidden="true" />
                <span>
                  {selectedPlan.maxSubmissionsPerMonth === -1
                    ? t('pricing.unlimited')
                    : t('pricing.upToSubmissions', {
                        count: selectedPlan.maxSubmissionsPerMonth,
                      })}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A54]" aria-hidden="true" />
                <span>
                  {t('pricing.approvalLevels', { count: selectedPlan.maxApprovalLevels })}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A54]" aria-hidden="true" />
                <span>
                  {selectedPlan.customBrandingEnabled
                    ? t('pricing.customBrandingIncluded')
                    : t('pricing.customBrandingUnavailable')}
                </span>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
