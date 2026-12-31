import { useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  FileText,
  IndianRupee,
  Pencil,
  Search,
  Shield,
  Wrench,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ErrorState, LoadingState } from '../components/StateView';
import { apiFetch, ApiClientError } from '../lib/api';

type PlanCode = 'starter' | 'growth' | 'enterprise';
type ServiceStatus = 'submitted' | 'in_review' | 'scheduled' | 'completed';

interface OverviewData {
  totalOrganisations: number;
  activeOrganisations: number;
  suspendedOrganisations: number;
  totalRevenueInr: number;
  totalPublishedForms: number;
  monthlySubmissionsCount: number;
  openServiceRequestsCount: number;
  planBreakdown: Record<PlanCode, number>;
}

interface TenantRow {
  id: string;
  code: string;
  name: string;
  status: 'active' | 'suspended';
  createdAt: string;
  planCode: PlanCode;
  planName: string;
  priceMonthlyInr: number;
  activeFormsCount: number;
  maxForms: number;
  monthlySubmissionsCount: number;
  maxSubmissionsPerMonth: number;
  totalPaidInr: number;
}

interface PlanRow {
  id: string;
  code: PlanCode;
  name: string;
  description: string;
  priceMonthlyInr: number;
  maxForms: number;
  maxSubmissionsPerMonth: number;
  maxApprovalLevels: number;
  customBrandingEnabled: boolean;
  prioritySupport: boolean;
  isActive: boolean;
}

interface ServiceRequestRow {
  id: string;
  tenantId: string;
  tenantCode: string;
  orgName: string;
  requesterEmail: string;
  serviceType: string;
  title: string;
  details: string;
  status: ServiceStatus;
  adminNotes: string | null;
  createdAt: string;
}

export function SuperAdminPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Organisations filters & modals
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [planTarget, setPlanTarget] = useState<TenantRow | null>(null);
  const [selectedPlanCode, setSelectedPlanCode] = useState<PlanCode>('growth');
  const [planNote, setPlanNote] = useState('');
  const [statusTarget, setStatusTarget] = useState<TenantRow | null>(null);

  // Edit plan modal
  const [editingPlan, setEditingPlan] = useState<PlanRow | null>(null);
  const [planDraft, setPlanDraft] = useState({
    priceMonthlyInr: 0,
    maxForms: 3,
    maxSubmissionsPerMonth: 200,
    maxApprovalLevels: 2,
    customBrandingEnabled: false,
    prioritySupport: false,
  });

  // Service request inline edits
  const [srDrafts, setSrDrafts] = useState<
    Record<string, { status: ServiceStatus; adminNotes: string }>
  >({});

  const overviewQuery = useQuery({
    queryKey: ['super-admin-overview'],
    queryFn: () => apiFetch<OverviewData>('/api/v1/super-admin/overview'),
  });

  const tenantsQuery = useQuery({
    queryKey: ['super-admin-tenants', search, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      const qs = params.toString();
      return apiFetch<{ items: TenantRow[] }>(
        `/api/v1/super-admin/tenants${qs ? `?${qs}` : ''}`,
      );
    },
  });

  const plansQuery = useQuery({
    queryKey: ['super-admin-plans'],
    queryFn: () => apiFetch<{ items: PlanRow[] }>('/api/v1/super-admin/plans'),
  });

  const srQuery = useQuery({
    queryKey: ['super-admin-service-requests'],
    queryFn: () =>
      apiFetch<{ items: ServiceRequestRow[] }>('/api/v1/super-admin/service-requests'),
  });

  const statusMutation = useMutation({
    mutationFn: (vars: { id: string; status: 'active' | 'suspended' }) =>
      apiFetch(`/api/v1/super-admin/tenants/${vars.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: vars.status }),
      }),
    onSuccess: (_, vars) => {
      setBannerError(null);
      setBannerSuccess(
        vars.status === 'suspended'
          ? t('superAdmin.tenantSuspendedSuccess')
          : t('superAdmin.tenantActivatedSuccess'),
      );
      setStatusTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['super-admin-tenants'] });
      void queryClient.invalidateQueries({ queryKey: ['super-admin-overview'] });
    },
    onError: (err) => {
      setBannerSuccess(null);
      setBannerError(err instanceof ApiClientError ? err.message : t('app.errorFallback'));
      setStatusTarget(null);
    },
  });

  const overridePlanMutation = useMutation({
    mutationFn: (vars: { id: string; planCode: PlanCode; note: string }) =>
      apiFetch(`/api/v1/super-admin/tenants/${vars.id}/plan`, {
        method: 'POST',
        body: JSON.stringify({ planCode: vars.planCode, note: vars.note || undefined }),
      }),
    onSuccess: () => {
      setBannerError(null);
      setBannerSuccess(t('superAdmin.planOverrideSuccess'));
      setPlanTarget(null);
      setPlanNote('');
      void queryClient.invalidateQueries({ queryKey: ['super-admin-tenants'] });
      void queryClient.invalidateQueries({ queryKey: ['super-admin-overview'] });
    },
    onError: (err) => {
      setBannerSuccess(null);
      setBannerError(err instanceof ApiClientError ? err.message : t('app.errorFallback'));
      setPlanTarget(null);
    },
  });

  const updatePlanMutation = useMutation({
    mutationFn: (vars: { id: string; payload: typeof planDraft }) =>
      apiFetch(`/api/v1/super-admin/plans/${vars.id}`, {
        method: 'PATCH',
        body: JSON.stringify(vars.payload),
      }),
    onSuccess: () => {
      setBannerError(null);
      setBannerSuccess(t('superAdmin.planSavedSuccess'));
      setEditingPlan(null);
      void queryClient.invalidateQueries({ queryKey: ['super-admin-plans'] });
      void queryClient.invalidateQueries({ queryKey: ['public-plans'] });
    },
    onError: (err) => {
      setBannerSuccess(null);
      setBannerError(err instanceof ApiClientError ? err.message : t('app.errorFallback'));
    },
  });

  const updateSrMutation = useMutation({
    mutationFn: (vars: { id: string; status: ServiceStatus; adminNotes: string }) =>
      apiFetch(`/api/v1/super-admin/service-requests/${vars.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: vars.status, adminNotes: vars.adminNotes }),
      }),
    onSuccess: () => {
      setBannerError(null);
      setBannerSuccess(t('superAdmin.serviceRequestSaved'));
      void queryClient.invalidateQueries({ queryKey: ['super-admin-service-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['super-admin-overview'] });
    },
    onError: (err) => {
      setBannerSuccess(null);
      setBannerError(err instanceof ApiClientError ? err.message : t('app.errorFallback'));
    },
  });

  function openEditPlan(plan: PlanRow) {
    setEditingPlan(plan);
    setPlanDraft({
      priceMonthlyInr: plan.priceMonthlyInr,
      maxForms: plan.maxForms,
      maxSubmissionsPerMonth: plan.maxSubmissionsPerMonth,
      maxApprovalLevels: plan.maxApprovalLevels,
      customBrandingEnabled: plan.customBrandingEnabled,
      prioritySupport: plan.prioritySupport,
    });
  }

  function handleSavePlan(e: FormEvent) {
    e.preventDefault();
    if (!editingPlan) return;
    updatePlanMutation.mutate({ id: editingPlan.id, payload: planDraft });
  }

  if (overviewQuery.isLoading) return <LoadingState />;
  if (overviewQuery.error || !overviewQuery.data) {
    return (
      <ErrorState
        message={
          overviewQuery.error instanceof Error
            ? overviewQuery.error.message
            : t('app.errorFallback')
        }
        onRetry={() => void overviewQuery.refetch()}
      />
    );
  }

  const overview = overviewQuery.data;
  const totalPlanOrgs = Math.max(
    1,
    overview.planBreakdown.starter +
      overview.planBreakdown.growth +
      overview.planBreakdown.enterprise,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="h-6 w-6 text-[#5B3FD6]" aria-hidden="true" />
            <h1 className="text-2xl font-bold text-[#151A33]">{t('superAdmin.heading')}</h1>
          </div>
          <p className="mt-1 text-sm text-[#4A5473]">{t('superAdmin.subheading')}</p>
        </div>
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

      <Tabs.Root defaultValue="overview" className="space-y-5">
        <Tabs.List
          aria-label={t('superAdmin.heading')}
          className="flex flex-wrap gap-1 border-b border-[#D5DBEC]"
        >
          {[
            { value: 'overview', label: t('superAdmin.tabOverview') },
            { value: 'organisations', label: t('superAdmin.tabOrganisations') },
            { value: 'plans', label: t('superAdmin.tabPlans') },
            { value: 'service-requests', label: t('superAdmin.tabServiceRequests') },
          ].map((tab) => (
            <Tabs.Trigger
              key={tab.value}
              value={tab.value}
              className="border-b-2 border-transparent px-4 py-2.5 text-sm font-semibold text-[#4A5473] transition-colors hover:text-[#151A33] data-[state=active]:border-[#5B3FD6] data-[state=active]:text-[#3B23A8]"
            >
              {tab.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {/* Tab 1: Overview */}
        <Tabs.Content value="overview" className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#D5DBEC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#4A5473]">
                <span>{t('superAdmin.kpiTotalOrgs')}</span>
                <Building2 className="h-4 w-4 text-[#5B3FD6]" aria-hidden="true" />
              </div>
              <div className="mt-2 text-3xl font-bold text-[#151A33]">
                {overview.totalOrganisations}
              </div>
              <div className="mt-1 text-xs text-[#4A5473]">
                {t('superAdmin.kpiOrgSplit', {
                  active: overview.activeOrganisations,
                  suspended: overview.suspendedOrganisations,
                })}
              </div>
            </div>

            <div className="rounded-xl border border-[#D5DBEC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#4A5473]">
                <span>{t('superAdmin.kpiRevenue')}</span>
                <IndianRupee className="h-4 w-4 text-[#0B7A54]" aria-hidden="true" />
              </div>
              <div className="mt-2 text-3xl font-bold text-[#151A33]">
                ₹{overview.totalRevenueInr.toLocaleString('en-IN')}
              </div>
              <div className="mt-1 text-xs text-[#4A5473]">{t('superAdmin.kpiRevenueHint')}</div>
            </div>

            <div className="rounded-xl border border-[#D5DBEC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#4A5473]">
                <span>{t('superAdmin.kpiFormsAndSubs')}</span>
                <FileText className="h-4 w-4 text-[#0B7A8C]" aria-hidden="true" />
              </div>
              <div className="mt-2 text-3xl font-bold text-[#151A33]">
                {overview.totalPublishedForms}
              </div>
              <div className="mt-1 text-xs text-[#4A5473]">
                {t('superAdmin.kpiMonthlySubs', { count: overview.monthlySubmissionsCount })}
              </div>
            </div>

            <div className="rounded-xl border border-[#D5DBEC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#4A5473]">
                <span>{t('superAdmin.kpiOpenRequests')}</span>
                <Wrench className="h-4 w-4 text-[#A65708]" aria-hidden="true" />
              </div>
              <div className="mt-2 text-3xl font-bold text-[#151A33]">
                {overview.openServiceRequestsCount}
              </div>
              <div className="mt-1 text-xs text-[#4A5473]">{t('superAdmin.kpiOpenRequestsHint')}</div>
            </div>
          </div>

          <section className="rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
            <h2 className="text-base font-bold text-[#151A33]">{t('superAdmin.planDistribution')}</h2>
            <div className="mt-4 space-y-4">
              {(['starter', 'growth', 'enterprise'] as const).map((code) => {
                const count = overview.planBreakdown[code] ?? 0;
                const pct = Math.round((count / totalPlanOrgs) * 100);
                const color =
                  code === 'enterprise'
                    ? 'bg-[#0B7A8C]'
                    : code === 'growth'
                      ? 'bg-[#5B3FD6]'
                      : 'bg-[#626C8C]';
                return (
                  <div key={code}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="font-semibold capitalize text-[#151A33]">{code}</span>
                      <span className="font-mono text-xs font-semibold text-[#4A5473]">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E6E9F4]">
                      <div
                        className={`h-full rounded-full ${color}`}
                        style={{ width: `${Math.max(pct, count > 0 ? 5 : 0)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </Tabs.Content>

        {/* Tab 2: Organisations */}
        <Tabs.Content value="organisations" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#626C8C]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={t('superAdmin.searchOrgs')}
                placeholder={t('superAdmin.searchOrgs')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full py-2 pl-9 pr-3 text-sm"
              />
            </div>
            <label htmlFor="sa-status-filter" className="sr-only">
              {t('superAdmin.statusFilter')}
            </label>
            <select
              id="sa-status-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')
              }
              className="px-3 py-2 text-sm"
            >
              <option value="all">{t('superAdmin.filterAll')}</option>
              <option value="active">{t('superAdmin.filterActive')}</option>
              <option value="suspended">{t('superAdmin.filterSuspended')}</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#D5DBEC] bg-white shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#D5DBEC] bg-[#F5F5FC] text-xs uppercase text-[#4A5473]">
                <tr>
                  <th className="px-4 py-3">{t('superAdmin.colOrg')}</th>
                  <th className="px-4 py-3">{t('superAdmin.colPlan')}</th>
                  <th className="px-4 py-3">{t('superAdmin.colUsage')}</th>
                  <th className="px-4 py-3">{t('superAdmin.colPaid')}</th>
                  <th className="px-4 py-3">{t('superAdmin.colStatus')}</th>
                  <th className="px-4 py-3 text-right">{t('superAdmin.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E9F4]">
                {(tenantsQuery.data?.items ?? []).map((tenant) => (
                  <tr key={tenant.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#151A33]">{tenant.name}</div>
                      <div className="font-mono text-xs text-[#4A5473]">{tenant.code}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-[#ECE9FF] px-2 py-0.5 text-xs font-semibold text-[#3B23A8]">
                        {tenant.planName}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#4A5473]">
                      <div>
                        {tenant.activeFormsCount} /{' '}
                        {tenant.maxForms === -1 ? '∞' : tenant.maxForms} forms
                      </div>
                      <div>
                        {tenant.monthlySubmissionsCount} /{' '}
                        {tenant.maxSubmissionsPerMonth === -1
                          ? '∞'
                          : tenant.maxSubmissionsPerMonth}{' '}
                        subs
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#151A33]">
                      ₹{tenant.totalPaidInr.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-semibold uppercase ${
                          tenant.status === 'active'
                            ? 'bg-[#E1F7EE] text-[#0A5C40]'
                            : 'bg-[#FDECEC] text-[#8F1D1D]'
                        }`}
                      >
                        {tenant.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPlanTarget(tenant);
                            setSelectedPlanCode(tenant.planCode);
                          }}
                          className="rounded-lg border border-[#D5DBEC] bg-white px-2.5 py-1 text-xs font-semibold text-[#151A33] hover:bg-[#F5F5FC]"
                        >
                          {t('superAdmin.changePlanBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setStatusTarget(tenant)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            tenant.status === 'active'
                              ? 'border border-[#C2272E]/30 bg-[#FDECEC] text-[#8F1D1D] hover:bg-[#FCD8D8]'
                              : 'border border-[#0B7A54]/30 bg-[#E1F7EE] text-[#0A5C40] hover:bg-[#C9F0E1]'
                          }`}
                        >
                          {tenant.status === 'active'
                            ? t('superAdmin.suspendBtn')
                            : t('superAdmin.activateBtn')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tabs.Content>

        {/* Tab 3: Subscription Plans */}
        <Tabs.Content value="plans" className="grid gap-4 md:grid-cols-3">
          {(plansQuery.data?.items ?? []).map((plan) => (
            <section
              key={plan.id}
              className="flex flex-col justify-between rounded-xl border border-[#D5DBEC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)]"
            >
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-[#151A33]">{plan.name}</h2>
                  <span className="rounded bg-[#ECE9FF] px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-[#3B23A8]">
                    {plan.code}
                  </span>
                </div>
                <div className="mt-2 text-2xl font-bold text-[#151A33]">
                  ₹{plan.priceMonthlyInr.toLocaleString('en-IN')}
                  <span className="text-xs font-normal text-[#4A5473]"> / mo</span>
                </div>
                <dl className="mt-4 space-y-1.5 text-xs text-[#4A5473]">
                  <div className="flex justify-between">
                    <dt>{t('superAdmin.planMaxForms')}</dt>
                    <dd className="font-mono font-semibold text-[#151A33]">
                      {plan.maxForms === -1 ? t('pricing.unlimited') : plan.maxForms}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>{t('superAdmin.planMaxSubs')}</dt>
                    <dd className="font-mono font-semibold text-[#151A33]">
                      {plan.maxSubmissionsPerMonth === -1
                        ? t('pricing.unlimited')
                        : plan.maxSubmissionsPerMonth.toLocaleString('en-IN')}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>{t('superAdmin.planMaxLevels')}</dt>
                    <dd className="font-mono font-semibold text-[#151A33]">
                      {plan.maxApprovalLevels}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>{t('superAdmin.planBranding')}</dt>
                    <dd className="font-semibold text-[#151A33]">
                      {plan.customBrandingEnabled ? t('app.yes') : t('app.no')}
                    </dd>
                  </div>
                </dl>
              </div>
              <button
                type="button"
                onClick={() => openEditPlan(plan)}
                className="mt-5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#D5DBEC] bg-[#F5F5FC] px-3 text-xs font-semibold text-[#151A33] hover:bg-[#ECE9FF] hover:text-[#3B23A8]"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('superAdmin.editPlanBtn')}</span>
              </button>
            </section>
          ))}
        </Tabs.Content>

        {/* Tab 4: Service Requests */}
        <Tabs.Content value="service-requests" className="space-y-4">
          {(srQuery.data?.items ?? []).length === 0 ? (
            <div className="rounded-xl border border-[#D5DBEC] bg-white p-6 text-sm text-[#4A5473]">
              {t('superAdmin.noServiceRequests')}
            </div>
          ) : (
            <div className="space-y-3">
              {(srQuery.data?.items ?? []).map((sr) => {
                const draft = srDrafts[sr.id] ?? {
                  status: sr.status,
                  adminNotes: sr.adminNotes ?? '',
                };
                return (
                  <article
                    key={sr.id}
                    className="rounded-xl border border-[#D5DBEC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-[#ECE9FF] px-2 py-0.5 font-mono text-xs font-semibold text-[#3B23A8]">
                            {sr.tenantCode}
                          </span>
                          <span className="text-xs font-medium text-[#4A5473]">{sr.orgName}</span>
                          <span className="text-xs text-[#626C8C]">• {sr.requesterEmail}</span>
                        </div>
                        <h3 className="mt-1.5 text-base font-bold text-[#151A33]">{sr.title}</h3>
                        <p className="mt-1 text-sm text-[#4A5473]">{sr.details}</p>
                      </div>
                      <span className="rounded bg-[#F2F4FB] px-2.5 py-1 text-xs font-semibold text-[#0B6F82]">
                        {t(`billing.serviceTypes.${sr.serviceType}`)}
                      </span>
                    </div>

                    <div className="mt-4 grid gap-3 border-t border-[#E6E9F4] pt-4 sm:grid-cols-[180px_1fr_auto] sm:items-end">
                      <div>
                        <label
                          htmlFor={`sr-status-${sr.id}`}
                          className="block text-xs font-semibold text-[#151A33]"
                        >
                          {t('superAdmin.colStatus')}
                        </label>
                        <select
                          id={`sr-status-${sr.id}`}
                          value={draft.status}
                          onChange={(e) =>
                            setSrDrafts((prev) => ({
                              ...prev,
                              [sr.id]: {
                                ...draft,
                                status: e.target.value as ServiceStatus,
                              },
                            }))
                          }
                          className="mt-1 w-full px-3 py-1.5 text-sm"
                        >
                          <option value="submitted">Submitted</option>
                          <option value="in_review">In Review</option>
                          <option value="scheduled">Scheduled</option>
                          <option value="completed">Completed</option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor={`sr-notes-${sr.id}`}
                          className="block text-xs font-semibold text-[#151A33]"
                        >
                          {t('superAdmin.adminNotesLabel')}
                        </label>
                        <input
                          id={`sr-notes-${sr.id}`}
                          type="text"
                          value={draft.adminNotes}
                          onChange={(e) =>
                            setSrDrafts((prev) => ({
                              ...prev,
                              [sr.id]: { ...draft, adminNotes: e.target.value },
                            }))
                          }
                          placeholder={t('superAdmin.adminNotesPlaceholder')}
                          className="mt-1 w-full px-3 py-1.5 text-sm"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={updateSrMutation.isPending}
                        onClick={() =>
                          updateSrMutation.mutate({
                            id: sr.id,
                            status: draft.status,
                            adminNotes: draft.adminNotes,
                          })
                        }
                        className="h-9 rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white hover:bg-[#3B23A8] disabled:opacity-60"
                      >
                        {t('superAdmin.saveBtn')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Tabs.Content>
      </Tabs.Root>

      {/* Change Tenant Plan Dialog */}
      <Dialog.Root open={Boolean(planTarget)} onOpenChange={(o) => !o && setPlanTarget(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <Dialog.Title className="text-lg font-bold text-[#151A33]">
                {t('superAdmin.changePlanDialogTitle')}
              </Dialog.Title>
              <Dialog.Close aria-label={t('hub.cancel')} className="p-1 text-[#4A5473]">
                <X className="h-4 w-4" aria-hidden="true" />
              </Dialog.Close>
            </div>
            {planTarget ? (
              <div className="mt-3 space-y-4">
                <Dialog.Description className="text-sm text-[#4A5473]">
                  {planTarget.name} ({planTarget.code})
                </Dialog.Description>
                <div>
                  <label htmlFor="override-plan" className="block text-sm font-semibold text-[#151A33]">
                    {t('superAdmin.colPlan')}
                  </label>
                  <select
                    id="override-plan"
                    value={selectedPlanCode}
                    onChange={(e) => setSelectedPlanCode(e.target.value as PlanCode)}
                    className="mt-1 w-full px-3 py-2 text-sm"
                  >
                    <option value="starter">Starter</option>
                    <option value="growth">Growth</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="override-note" className="block text-sm font-semibold text-[#151A33]">
                    {t('superAdmin.overrideNoteLabel')}
                  </label>
                  <input
                    id="override-note"
                    type="text"
                    value={planNote}
                    onChange={(e) => setPlanNote(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPlanTarget(null)}
                    className="h-9 rounded-lg border border-[#D5DBEC] px-4 text-sm font-semibold text-[#151A33]"
                  >
                    {t('hub.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={overridePlanMutation.isPending}
                    onClick={() =>
                      overridePlanMutation.mutate({
                        id: planTarget.id,
                        planCode: selectedPlanCode,
                        note: planNote,
                      })
                    }
                    className="h-9 rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white hover:bg-[#3B23A8]"
                  >
                    {t('superAdmin.applyPlanBtn')}
                  </button>
                </div>
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Suspend / Activate Confirmation Dialog */}
      <Dialog.Root open={Boolean(statusTarget)} onOpenChange={(o) => !o && setStatusTarget(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-xl">
            <Dialog.Title className="text-lg font-bold text-[#151A33]">
              {statusTarget?.status === 'active'
                ? t('superAdmin.suspendDialogTitle')
                : t('superAdmin.activateDialogTitle')}
            </Dialog.Title>
            {statusTarget ? (
              <div className="mt-3 space-y-4">
                <Dialog.Description className="text-sm text-[#4A5473]">
                  {statusTarget.status === 'active'
                    ? t('superAdmin.suspendDialogBody', { name: statusTarget.name })
                    : t('superAdmin.activateDialogBody', { name: statusTarget.name })}
                </Dialog.Description>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setStatusTarget(null)}
                    className="h-9 rounded-lg border border-[#D5DBEC] px-4 text-sm font-semibold text-[#151A33]"
                  >
                    {t('hub.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={statusMutation.isPending}
                    onClick={() =>
                      statusMutation.mutate({
                        id: statusTarget.id,
                        status: statusTarget.status === 'active' ? 'suspended' : 'active',
                      })
                    }
                    className={`h-9 rounded-lg px-4 text-sm font-semibold text-white ${
                      statusTarget.status === 'active'
                        ? 'bg-[#C2272E] hover:bg-[#8F1D1D]'
                        : 'bg-[#0B7A54] hover:bg-[#0A5C40]'
                    }`}
                  >
                    {statusTarget.status === 'active'
                      ? t('superAdmin.suspendBtn')
                      : t('superAdmin.activateBtn')}
                  </button>
                </div>
              </div>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Edit Plan Dialog */}
      <Dialog.Root open={Boolean(editingPlan)} onOpenChange={(o) => !o && setEditingPlan(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <Dialog.Title className="text-lg font-bold text-[#151A33]">
                {t('superAdmin.editPlanDialogTitle', { plan: editingPlan?.name ?? '' })}
              </Dialog.Title>
              <Dialog.Close aria-label={t('hub.cancel')} className="p-1 text-[#4A5473]">
                <X className="h-4 w-4" aria-hidden="true" />
              </Dialog.Close>
            </div>
            <Dialog.Description className="mt-1 text-xs text-[#4A5473]">
              {t('superAdmin.editPlanHint')}
            </Dialog.Description>
            <form onSubmit={handleSavePlan} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ep-price" className="block text-xs font-semibold text-[#151A33]">
                    {t('superAdmin.planPrice')}
                  </label>
                  <input
                    id="ep-price"
                    type="number"
                    min={0}
                    value={planDraft.priceMonthlyInr}
                    onChange={(e) =>
                      setPlanDraft((p) => ({ ...p, priceMonthlyInr: Number(e.target.value) }))
                    }
                    className="mt-1 w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ep-levels" className="block text-xs font-semibold text-[#151A33]">
                    {t('superAdmin.planMaxLevels')}
                  </label>
                  <input
                    id="ep-levels"
                    type="number"
                    min={1}
                    max={10}
                    value={planDraft.maxApprovalLevels}
                    onChange={(e) =>
                      setPlanDraft((p) => ({ ...p, maxApprovalLevels: Number(e.target.value) }))
                    }
                    className="mt-1 w-full px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ep-forms" className="block text-xs font-semibold text-[#151A33]">
                    {t('superAdmin.planMaxForms')}
                  </label>
                  <input
                    id="ep-forms"
                    type="number"
                    min={-1}
                    value={planDraft.maxForms}
                    onChange={(e) =>
                      setPlanDraft((p) => ({ ...p, maxForms: Number(e.target.value) }))
                    }
                    className="mt-1 w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ep-subs" className="block text-xs font-semibold text-[#151A33]">
                    {t('superAdmin.planMaxSubs')}
                  </label>
                  <input
                    id="ep-subs"
                    type="number"
                    min={-1}
                    value={planDraft.maxSubmissionsPerMonth}
                    onChange={(e) =>
                      setPlanDraft((p) => ({
                        ...p,
                        maxSubmissionsPerMonth: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 pt-1 text-sm text-[#151A33]">
                <input
                  type="checkbox"
                  checked={planDraft.customBrandingEnabled}
                  onChange={(e) =>
                    setPlanDraft((p) => ({ ...p, customBrandingEnabled: e.target.checked }))
                  }
                />
                <span>{t('superAdmin.planBranding')}</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingPlan(null)}
                  className="h-9 rounded-lg border border-[#D5DBEC] px-4 text-sm font-semibold text-[#151A33]"
                >
                  {t('hub.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={updatePlanMutation.isPending}
                  className="h-9 rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white hover:bg-[#3B23A8]"
                >
                  {t('superAdmin.saveBtn')}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
