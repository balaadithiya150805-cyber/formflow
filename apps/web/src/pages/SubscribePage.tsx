import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Check, CheckCircle2, ReceiptText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorState, LoadingState } from '../components/StateView';
import { apiFetch, ApiClientError } from '../lib/api';
import type { PublicPlan } from './PricingPage';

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
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<SubscribeResult | null>(null);

  const selectedPlan = data?.items.find((p) => p.code === selectedPlanCode) ?? data?.items[0];

  useEffect(() => {
    if (!selectedPlan) return;
    if (selectedPlan.priceMonthlyInr === 0) {
      setPaymentMethod('free_tier');
    } else if (paymentMethod === 'free_tier') {
      setPaymentMethod('simulated_upi');
    }
  }, [selectedPlan, paymentMethod]);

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
    try {
      const res = await apiFetch<SubscribeResult>('/api/v1/public/subscribe', {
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
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E1F7EE]">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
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
    <div className="mx-auto max-w-5xl space-y-6 py-2">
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

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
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

        <aside className="h-fit rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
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
        </aside>
      </div>
    </div>
  );
}
