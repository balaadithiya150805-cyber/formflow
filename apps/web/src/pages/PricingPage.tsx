import { useQuery } from '@tanstack/react-query';
import { Check, Layers, Palette, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ErrorState, LoadingState } from '../components/StateView';
import { apiFetch } from '../lib/api';

export interface PublicPlan {
  id: string;
  code: 'starter' | 'growth' | 'enterprise';
  name: string;
  description: string;
  priceMonthlyInr: number;
  maxForms: number;
  maxSubmissionsPerMonth: number;
  maxApprovalLevels: number;
  customBrandingEnabled: boolean;
  prioritySupport: boolean;
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function PricingPage() {
  const { t } = useTranslation();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['public-plans'],
    queryFn: () => apiFetch<{ items: PublicPlan[] }>('/api/v1/public/plans'),
  });

  if (isLoading) return <LoadingState />;
  if (error || !data) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : t('app.errorFallback')}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-10 py-4">
      <div className="flex flex-col items-center text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D5D3F5] bg-[#ECE9FF] px-3 py-1 text-xs font-semibold text-[#3B23A8]">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          {t('pricing.badge')}
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-[#151A33]">
          {t('pricing.heading')}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[#4A5473]">
          {t('pricing.subheading')}
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {data.items.map((plan) => {
          const isRecommended = plan.code === 'growth';
          const formsText =
            plan.maxForms === -1
              ? t('pricing.unlimited')
              : t('pricing.upToForms', { count: plan.maxForms });
          const subsText =
            plan.maxSubmissionsPerMonth === -1
              ? t('pricing.unlimited')
              : t('pricing.upToSubmissions', {
                  count: plan.maxSubmissionsPerMonth,
                });

          return (
            <section
              key={plan.id}
              aria-labelledby={`plan-heading-${plan.code}`}
              className={`relative flex flex-col justify-between rounded-xl border bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)] ${
                isRecommended
                  ? 'border-[#5B3FD6] ring-2 ring-[#5B3FD6]/15'
                  : 'border-[#D5DBEC]'
              }`}
            >
              {isRecommended ? (
                <span className="absolute -top-3 left-6 rounded-full bg-[#5B3FD6] px-3 py-0.5 text-xs font-semibold text-white">
                  {t('pricing.recommended')}
                </span>
              ) : null}

              <div>
                <h2
                  id={`plan-heading-${plan.code}`}
                  className="text-lg font-bold text-[#151A33]"
                >
                  {plan.name}
                </h2>
                <p className="mt-1 min-h-[40px] text-sm text-[#4A5473]">
                  {plan.description}
                </p>

                <div className="mt-5 flex items-baseline gap-1 border-b border-[#D5DBEC] pb-5">
                  <span className="text-3xl font-bold text-[#151A33]">
                    {formatInr(plan.priceMonthlyInr)}
                  </span>
                  <span className="text-sm text-[#4A5473]">{t('pricing.perMonth')}</span>
                </div>

                <ul className="mt-5 space-y-3 text-sm text-[#151A33]">
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A54]" aria-hidden="true" />
                    <span>{formsText}</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A54]" aria-hidden="true" />
                    <span>{subsText}</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Layers className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A8C]" aria-hidden="true" />
                    <span>
                      {t('pricing.approvalLevels', { count: plan.maxApprovalLevels })}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    {plan.customBrandingEnabled ? (
                      <Palette className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FD6]" aria-hidden="true" />
                    ) : (
                      <X className="mt-0.5 h-4 w-4 shrink-0 text-[#626C8C]" aria-hidden="true" />
                    )}
                    <span
                      className={
                        plan.customBrandingEnabled ? 'text-[#151A33]' : 'text-[#4A5473]'
                      }
                    >
                      {plan.customBrandingEnabled
                        ? t('pricing.customBrandingIncluded')
                        : t('pricing.customBrandingUnavailable')}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    {plan.prioritySupport ? (
                      <ShieldCheck
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A54]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0B7A8C]" aria-hidden="true" />
                    )}
                    <span>
                      {plan.prioritySupport
                        ? t('pricing.prioritySupport')
                        : t('pricing.standardSupport')}
                    </span>
                  </li>
                </ul>
              </div>

              <Link
                to={`/subscribe?plan=${plan.code}`}
                className={`mt-7 inline-flex h-10 w-full items-center justify-center rounded-lg px-4 text-sm font-semibold transition-colors ${
                  isRecommended
                    ? 'bg-[#5B3FD6] text-white hover:bg-[#3B23A8]'
                    : 'border border-[#D5DBEC] bg-[#F5F5FC] text-[#151A33] hover:bg-[#ECE9FF] hover:text-[#3B23A8]'
                }`}
              >
                {plan.priceMonthlyInr === 0 ? t('pricing.getStarted') : t('pricing.subscribe')}
              </Link>
            </section>
          );
        })}
      </div>

      <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)] sm:p-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
          <div className="max-w-2xl">
            <span className="inline-block rounded bg-[#E1F7EE] px-2.5 py-0.5 text-xs font-semibold text-[#0A5C40]">
              {t('pricing.managedBadge')}
            </span>
            <h2 className="mt-2 text-xl font-bold text-[#151A33]">
              {t('pricing.managedHeading')}
            </h2>
            <p className="mt-1.5 text-sm text-[#4A5473]">
              {t('pricing.managedSubheading')}
            </p>
            <div className="mt-4 flex flex-wrap gap-3 text-xs font-semibold text-[#0B6F82]">
              <span className="rounded-lg border border-[#D5DBEC] bg-[#F2F4FB] px-3 py-1.5">
                {t('pricing.serviceDigitization')}
              </span>
              <span className="rounded-lg border border-[#D5DBEC] bg-[#F2F4FB] px-3 py-1.5">
                {t('pricing.serviceWorkflow')}
              </span>
              <span className="rounded-lg border border-[#D5DBEC] bg-[#F2F4FB] px-3 py-1.5">
                {t('pricing.serviceDeployment')}
              </span>
            </div>
          </div>
          <div className="shrink-0">
            <Link
              to="/login"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-[#0B7A8C] bg-white px-5 text-sm font-semibold text-[#0B6F82] transition-colors hover:bg-[#F2F4FB]"
            >
              {t('pricing.alreadyHaveAccount')}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
