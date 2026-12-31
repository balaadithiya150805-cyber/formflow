import { useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CreditCard,
  Palette,
  Printer,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ErrorState, LoadingState } from '../components/StateView';
import { apiFetch, ApiClientError } from '../lib/api';
import type { PublicPlan } from './PricingPage';

interface BillingInvoice {
  id: string;
  invoiceNumber: string;
  planCode: string;
  planName: string;
  amountInr: number;
  currency: string;
  status: 'paid' | 'pending';
  paymentMethod: string;
  paymentReference: string;
  issuedAt: string;
}

interface ServiceRequestItem {
  id: string;
  serviceType: 'custom_form_digitization' | 'workflow_setup' | 'private_deployment' | 'training';
  title: string;
  details: string;
  status: 'submitted' | 'in_review' | 'scheduled' | 'completed';
  createdAt: string;
}

interface BillingOverviewResponse {
  subscription: {
    id: string;
    status: string;
    billingCycle: string;
    currentPeriodStart: string;
    currentPeriodEnd: string;
  } | null;
  plan: PublicPlan | null;
  usage: {
    activeFormsCount: number;
    monthlySubmissionsCount: number;
  };
  entitlements: {
    customBrandingEnabled: boolean;
    maxApprovalLevels: number;
    prioritySupport: boolean;
  };
  availablePlans: PublicPlan[];
  invoices: BillingInvoice[];
  serviceRequests: ServiceRequestItem[];
}

function UsageBar({
  label,
  used,
  limit,
  unlimitedLabel,
}: {
  label: string;
  used: number;
  limit: number;
  unlimitedLabel: string;
}) {
  const isUnlimited = limit === -1;
  const pct = isUnlimited ? 10 : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
  const barColor = !isUnlimited && pct >= 90 ? 'bg-[#C2272E]' : !isUnlimited && pct >= 70 ? 'bg-[#A65708]' : 'bg-[#5B3FD6]';

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-sm">
        <span className="font-semibold text-[#151A33]">{label}</span>
        <span className="font-mono text-xs font-semibold text-[#4A5473]">
          {used} / {isUnlimited ? unlimitedLabel : limit.toLocaleString('en-IN')}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={isUnlimited ? 100 : limit}
        aria-valuenow={isUnlimited ? Math.min(used, 100) : used}
        className="h-2.5 w-full overflow-hidden rounded-full bg-[#E6E9F4]"
      >
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${Math.max(pct, used > 0 ? 4 : 0)}%` }}
        />
      </div>
    </div>
  );
}

export function BillingPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [pendingPlan, setPendingPlan] = useState<PublicPlan | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'simulated_upi' | 'simulated_card'>('simulated_upi');
  const [receiptInvoice, setReceiptInvoice] = useState<BillingInvoice | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [serviceType, setServiceType] = useState<ServiceRequestItem['serviceType']>('custom_form_digitization');
  const [reqTitle, setReqTitle] = useState('');
  const [reqDetails, setReqDetails] = useState('');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['billing-overview'],
    queryFn: () => apiFetch<BillingOverviewResponse>('/api/v1/billing/overview'),
  });

  const changePlanMutation = useMutation({
    mutationFn: (plan: PublicPlan) =>
      apiFetch<{ planCode: string; planName: string; invoice: BillingInvoice }>(
        '/api/v1/billing/change-plan',
        {
          method: 'POST',
          body: JSON.stringify({
            planCode: plan.code,
            paymentMethod: plan.priceMonthlyInr === 0 ? 'free_tier' : paymentMethod,
            billingCycle: 'monthly',
          }),
        },
      ),
    onSuccess: (res) => {
      setBannerError(null);
      setBannerSuccess(
        t('billing.planChangedSuccess', {
          plan: res.planName,
          invoice: res.invoice.invoiceNumber,
        }),
      );
      setPendingPlan(null);
      void queryClient.invalidateQueries({ queryKey: ['billing-overview'] });
    },
    onError: (err) => {
      setBannerSuccess(null);
      setBannerError(err instanceof ApiClientError ? err.message : t('app.errorFallback'));
      setPendingPlan(null);
    },
  });

  const serviceRequestMutation = useMutation({
    mutationFn: () =>
      apiFetch<ServiceRequestItem>('/api/v1/billing/service-requests', {
        method: 'POST',
        body: JSON.stringify({
          serviceType,
          title: reqTitle.trim(),
          details: reqDetails.trim(),
        }),
      }),
    onSuccess: () => {
      setBannerError(null);
      setBannerSuccess(t('billing.serviceRequestSuccess'));
      setReqTitle('');
      setReqDetails('');
      void queryClient.invalidateQueries({ queryKey: ['billing-overview'] });
    },
    onError: (err) => {
      setBannerSuccess(null);
      setBannerError(err instanceof ApiClientError ? err.message : t('app.errorFallback'));
    },
  });

  function handleServiceSubmit(e: FormEvent) {
    e.preventDefault();
    serviceRequestMutation.mutate();
  }

  if (isLoading) return <LoadingState />;
  if (error || !data) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : t('app.errorFallback')}
        onRetry={() => void refetch()}
      />
    );
  }

  const currentPlan = data.plan;
  const renewalDate = data.subscription
    ? new Date(data.subscription.currentPeriodEnd).toLocaleDateString('en-IN')
    : '—';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#151A33]">{t('billing.heading')}</h1>
        <p className="mt-1 text-sm text-[#4A5473]">{t('billing.subheading')}</p>
      </div>

      {bannerSuccess ? (
        <div
          className="flex items-start gap-2 rounded-lg border border-[#0B7A54]/30 bg-[#E1F7EE] p-3 text-sm font-medium text-[#0A5C40]"
          role="status"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{bannerSuccess}</span>
        </div>
      ) : null}

      {bannerError ? (
        <div
          className="flex items-start gap-2 rounded-lg border border-[#C2272E]/40 bg-[#FDECEC] p-3 text-sm font-medium text-[#8F1D1D]"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{bannerError}</span>
        </div>
      ) : null}

      {/* Current Plan & Usage */}
      <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D5DBEC] pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-bold text-[#151A33]">{t('billing.currentPlan')}</h2>
              <span className="rounded-full bg-[#ECE9FF] px-3 py-0.5 text-xs font-semibold uppercase tracking-wide text-[#3B23A8]">
                {currentPlan?.name ?? t('billing.noPlan')}
              </span>
            </div>
            <p className="mt-1 text-sm text-[#4A5473]">
              {t('billing.renewalDate')}: <span className="font-semibold text-[#151A33]">{renewalDate}</span>
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DBEC] bg-[#F2F4FB] px-3 py-1.5 text-[#151A33]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#0B7A8C]" aria-hidden="true" />
              {t('pricing.approvalLevels', { count: data.entitlements.maxApprovalLevels })}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 ${
                data.entitlements.customBrandingEnabled
                  ? 'border-[#0B7A54]/30 bg-[#E1F7EE] text-[#0A5C40]'
                  : 'border-[#D5DBEC] bg-[#F5F5FC] text-[#4A5473]'
              }`}
            >
              <Palette className="h-3.5 w-3.5" aria-hidden="true" />
              {data.entitlements.customBrandingEnabled
                ? t('billing.brandingEnabled')
                : t('billing.brandingLocked')}
            </span>
          </div>
        </div>

        <div className="mt-5 grid gap-6 md:grid-cols-2">
          <UsageBar
            label={t('billing.activeFormsUsage')}
            used={data.usage.activeFormsCount}
            limit={currentPlan?.maxForms ?? 3}
            unlimitedLabel={t('pricing.unlimited')}
          />
          <UsageBar
            label={t('billing.monthlySubmissionsUsage')}
            used={data.usage.monthlySubmissionsCount}
            limit={currentPlan?.maxSubmissionsPerMonth ?? 200}
            unlimitedLabel={t('pricing.unlimited')}
          />
        </div>
      </section>

      {/* Upgrade / Change Plan */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-[#151A33]">{t('billing.changePlanHeading')}</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {data.availablePlans.map((plan) => {
            const isCurrent = currentPlan?.code === plan.code;
            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)] ${
                  isCurrent ? 'border-[#5B3FD6] bg-[#FCFCFF]' : 'border-[#D5DBEC]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-[#151A33]">{plan.name}</h3>
                    {isCurrent ? (
                      <span className="rounded bg-[#ECE9FF] px-2 py-0.5 text-[11px] font-semibold text-[#3B23A8]">
                        {t('billing.activeBadge')}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-2 text-2xl font-bold text-[#151A33]">
                    ₹{plan.priceMonthlyInr.toLocaleString('en-IN')}
                    <span className="text-xs font-normal text-[#4A5473]"> {t('pricing.perMonth')}</span>
                  </div>
                  <ul className="mt-3 space-y-1.5 text-xs text-[#4A5473]">
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-[#0B7A54]" aria-hidden="true" />
                      {plan.maxForms === -1
                        ? t('pricing.unlimited')
                        : t('pricing.upToForms', { count: plan.maxForms })}
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-[#0B7A54]" aria-hidden="true" />
                      {plan.maxSubmissionsPerMonth === -1
                        ? t('pricing.unlimited')
                        : t('pricing.upToSubmissions', {
                            count: plan.maxSubmissionsPerMonth,
                          })}
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-[#0B7A54]" aria-hidden="true" />
                      {t('pricing.approvalLevels', { count: plan.maxApprovalLevels })}
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={isCurrent}
                  onClick={() => setPendingPlan(plan)}
                  className={`mt-4 h-9 w-full rounded-lg px-3 text-xs font-semibold transition-colors ${
                    isCurrent
                      ? 'cursor-not-allowed border border-[#D5DBEC] bg-[#F2F4FB] text-[#626C8C]'
                      : 'bg-[#5B3FD6] text-white hover:bg-[#3B23A8]'
                  }`}
                >
                  {isCurrent ? t('billing.currentPlanBtn') : t('billing.switchToPlan', { plan: plan.name })}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Managed Service Requests */}
      <section className="grid gap-6 lg:grid-cols-[400px_1fr]">
        <form
          onSubmit={handleServiceSubmit}
          className="space-y-4 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)]"
        >
          <div className="flex items-center gap-2">
            <Wrench className="h-5 w-5 text-[#0B7A8C]" aria-hidden="true" />
            <h2 className="text-base font-bold text-[#151A33]">{t('billing.serviceHeading')}</h2>
          </div>
          <p className="text-xs text-[#4A5473]">{t('billing.serviceSubheading')}</p>

          <div>
            <label htmlFor="sr-type" className="block text-sm font-semibold text-[#151A33]">
              {t('billing.serviceTypeLabel')}
            </label>
            <select
              id="sr-type"
              value={serviceType}
              onChange={(e) => setServiceType(e.target.value as ServiceRequestItem['serviceType'])}
              className="mt-1.5 w-full px-3 py-2 text-sm"
            >
              <option value="custom_form_digitization">{t('billing.serviceTypes.custom_form_digitization')}</option>
              <option value="workflow_setup">{t('billing.serviceTypes.workflow_setup')}</option>
              <option value="private_deployment">{t('billing.serviceTypes.private_deployment')}</option>
              <option value="training">{t('billing.serviceTypes.training')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="sr-title" className="block text-sm font-semibold text-[#151A33]">
              {t('billing.serviceTitleLabel')}
            </label>
            <input
              id="sr-title"
              type="text"
              required
              minLength={3}
              value={reqTitle}
              onChange={(e) => setReqTitle(e.target.value)}
              placeholder={t('billing.serviceTitlePlaceholder')}
              className="mt-1.5 w-full px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="sr-details" className="block text-sm font-semibold text-[#151A33]">
              {t('billing.serviceDetailsLabel')}
            </label>
            <textarea
              id="sr-details"
              required
              minLength={5}
              rows={3}
              value={reqDetails}
              onChange={(e) => setReqDetails(e.target.value)}
              placeholder={t('billing.serviceDetailsPlaceholder')}
              className="mt-1.5 w-full px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={serviceRequestMutation.isPending}
            className="h-9 w-full rounded-lg bg-[#0B7A8C] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0B6F82] disabled:opacity-60"
          >
            {serviceRequestMutation.isPending
              ? t('billing.serviceSubmitting')
              : t('billing.serviceSubmitBtn')}
          </button>
        </form>

        <div className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
          <h2 className="text-base font-bold text-[#151A33]">{t('billing.serviceListHeading')}</h2>
          {data.serviceRequests.length === 0 ? (
            <p className="mt-4 text-sm text-[#4A5473]">{t('billing.serviceEmpty')}</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#D5DBEC] text-xs uppercase text-[#4A5473]">
                  <tr>
                    <th className="py-2 pr-4">{t('billing.colTitle')}</th>
                    <th className="py-2 pr-4">{t('billing.colType')}</th>
                    <th className="py-2 pr-4">{t('billing.colStatus')}</th>
                    <th className="py-2">{t('billing.colDate')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E9F4]">
                  {data.serviceRequests.map((sr) => (
                    <tr key={sr.id}>
                      <td className="py-2.5 pr-4 font-medium text-[#151A33]">{sr.title}</td>
                      <td className="py-2.5 pr-4 text-xs text-[#4A5473]">
                        {t(`billing.serviceTypes.${sr.serviceType}`)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span className="rounded bg-[#ECE9FF] px-2 py-0.5 text-xs font-semibold uppercase text-[#3B23A8]">
                          {sr.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-xs text-[#4A5473]">
                        {new Date(sr.createdAt).toLocaleDateString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Invoices Table */}
      <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-[#5B3FD6]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#151A33]">{t('billing.invoicesHeading')}</h2>
        </div>

        {data.invoices.length === 0 ? (
          <p className="mt-4 text-sm text-[#4A5473]">{t('billing.invoicesEmpty')}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#D5DBEC] text-xs uppercase text-[#4A5473]">
                <tr>
                  <th className="py-2 pr-4">{t('billing.colInvoice')}</th>
                  <th className="py-2 pr-4">{t('billing.colDate')}</th>
                  <th className="py-2 pr-4">{t('billing.colPlan')}</th>
                  <th className="py-2 pr-4">{t('billing.colAmount')}</th>
                  <th className="py-2 pr-4">{t('billing.colStatus')}</th>
                  <th className="py-2 text-right">{t('billing.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E9F4]">
                {data.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-[#151A33]">
                      {inv.invoiceNumber}
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-[#4A5473]">
                      {new Date(inv.issuedAt).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-[#151A33]">{inv.planName}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-[#151A33]">
                      ₹{inv.amountInr.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="rounded bg-[#E1F7EE] px-2 py-0.5 text-xs font-semibold uppercase text-[#0A5C40]">
                        {inv.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setReceiptInvoice(inv)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D5DBEC] bg-white px-2.5 py-1 text-xs font-semibold text-[#151A33] hover:bg-[#F5F5FC]"
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t('billing.printReceipt')}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Confirm Plan Change Modal */}
      <Dialog.Root open={Boolean(pendingPlan)} onOpenChange={(open) => !open && setPendingPlan(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <Dialog.Title className="text-lg font-bold text-[#151A33]">
                {t('billing.confirmPlanTitle')}
              </Dialog.Title>
              <Dialog.Close
                aria-label={t('hub.cancel')}
                className="rounded p-1 text-[#4A5473] hover:bg-[#F5F5FC]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Dialog.Close>
            </div>
            {pendingPlan ? (
              <>
                <Dialog.Description className="mt-2 text-sm text-[#4A5473]">
                  {t('billing.confirmPlanBody', {
                    plan: pendingPlan.name,
                    amount: `₹${pendingPlan.priceMonthlyInr.toLocaleString('en-IN')}`,
                  })}
                </Dialog.Description>

                {pendingPlan.priceMonthlyInr > 0 ? (
                  <fieldset className="mt-4 rounded-lg border border-[#D5DBEC] bg-[#F5F5FC] p-3">
                    <legend className="px-1 text-xs font-semibold text-[#151A33]">
                      {t('subscribe.paymentHeading')}
                    </legend>
                    <div className="mt-1.5 space-y-2">
                      <label className="flex cursor-pointer items-center gap-2 text-sm text-[#151A33]">
                        <input
                          type="radio"
                          name="upgradePaymentMethod"
                          checked={paymentMethod === 'simulated_upi'}
                          onChange={() => setPaymentMethod('simulated_upi')}
                        />
                        <span>{t('subscribe.payUpi')}</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 text-sm text-[#151A33]">
                        <input
                          type="radio"
                          name="upgradePaymentMethod"
                          checked={paymentMethod === 'simulated_card'}
                          onChange={() => setPaymentMethod('simulated_card')}
                        />
                        <span>{t('subscribe.payCard')}</span>
                      </label>
                    </div>
                  </fieldset>
                ) : null}

                <div className="mt-5 flex justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPendingPlan(null)}
                    className="h-9 rounded-lg border border-[#D5DBEC] bg-white px-4 text-sm font-semibold text-[#151A33] hover:bg-[#F5F5FC]"
                  >
                    {t('hub.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={changePlanMutation.isPending}
                    onClick={() => changePlanMutation.mutate(pendingPlan)}
                    className="h-9 rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white hover:bg-[#3B23A8] disabled:opacity-60"
                  >
                    {changePlanMutation.isPending
                      ? t('billing.switching')
                      : t('billing.confirmSwitchBtn')}
                  </button>
                </div>
              </>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Printable Receipt Modal */}
      <Dialog.Root open={Boolean(receiptInvoice)} onOpenChange={(open) => !open && setReceiptInvoice(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <Dialog.Title className="text-lg font-bold text-[#151A33]">
                {t('billing.receiptTitle')}
              </Dialog.Title>
              <Dialog.Close
                aria-label={t('submissions.close')}
                className="rounded p-1 text-[#4A5473] hover:bg-[#F5F5FC]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Dialog.Close>
            </div>
            {receiptInvoice ? (
              <div className="mt-4 space-y-3 text-sm">
                <Dialog.Description className="text-xs text-[#4A5473]">
                  {t('billing.receiptSubtitle')}
                </Dialog.Description>
                <dl className="space-y-2 rounded-lg border border-[#D5DBEC] bg-[#F5F5FC] p-4">
                  <div className="flex justify-between">
                    <dt className="text-[#4A5473]">{t('billing.colInvoice')}</dt>
                    <dd className="font-mono font-semibold text-[#151A33]">
                      {receiptInvoice.invoiceNumber}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#4A5473]">{t('billing.colPlan')}</dt>
                    <dd className="font-semibold text-[#151A33]">{receiptInvoice.planName}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#4A5473]">{t('billing.colAmount')}</dt>
                    <dd className="font-mono font-semibold text-[#151A33]">
                      ₹{receiptInvoice.amountInr.toLocaleString('en-IN')}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#4A5473]">{t('billing.colStatus')}</dt>
                    <dd className="font-semibold uppercase text-[#0A5C40]">{receiptInvoice.status}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#4A5473]">{t('billing.paymentRef')}</dt>
                    <dd className="font-mono text-xs text-[#4A5473]">
                      {receiptInvoice.paymentReference}
                    </dd>
                  </div>
                </dl>
                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white hover:bg-[#3B23A8]"
                  >
                    <Printer className="h-4 w-4" aria-hidden="true" />
                    <span>{t('billing.printNow')}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
