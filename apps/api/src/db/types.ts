import type { ColumnType, Generated } from 'kysely';
import type { PlatformRole } from '@formflow/shared';

export type Timestamp = ColumnType<Date, Date | string, Date | string>;

export interface TenantsTable {
  id: Generated<string>;
  code: string;
  name: string;
  status: 'active' | 'suspended';
  created_at: Generated<Timestamp>;
}

export interface IdentitiesTable {
  id: Generated<string>;
  email: string;
  password_hash: string;
  display_name: string;
  status: 'active' | 'locked' | 'disabled';
  created_at: Generated<Timestamp>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface DepartmentsTable {
  id: Generated<string>;
  tenant_id: string;
  code: string;
  name: string;
  created_at: Generated<Timestamp>;
}

export interface DesignationsTable {
  id: Generated<string>;
  tenant_id: string;
  code: string;
  name: string;
  created_at: Generated<Timestamp>;
}

export interface MembershipsTable {
  id: Generated<string>;
  tenant_id: string;
  identity_id: string;
  role: PlatformRole;
  department_id: string | null;
  designation_id: string | null;
  status: 'active' | 'inactive';
  created_at: Generated<Timestamp>;
}

export interface RefreshTokensTable {
  id: Generated<string>;
  identity_id: string;
  tenant_id: string;
  family_id: string;
  token_hash: string;
  expires_at: Timestamp;
  revoked_at: Timestamp | null;
  created_at: Generated<Timestamp>;
}

export interface AuditLogsTable {
  id: Generated<string>;
  tenant_id: string;
  seq_num: number;
  actor_id: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  payload_json: Record<string, unknown>;
  prev_hash: string;
  curr_hash: string;
  created_at: ColumnType<Date, Date | string | undefined, never>;
}

export interface OutboxTable {
  id: Generated<string>;
  tenant_id: string;
  type: string;
  payload: Record<string, unknown>;
  created_at: Generated<Timestamp>;
  processed_at: Timestamp | null;
}

export interface RefCountersTable {
  tenant_id: string;
  form_code: string;
  year: number;
  last_seq: number;
}

export interface FormDefinitionsTable {
  id: Generated<string>;
  tenant_id: string;
  code: string;
  name: string;
  latest_version: number;
  latest_generation: number;
  status: 'active' | 'archived';
  created_at: Generated<Timestamp>;
}

export interface FormVersionsTable {
  id: Generated<string>;
  tenant_id: string;
  form_definition_id: string;
  version: number;
  generation: number;
  physical_table: string;
  form_schema: Record<string, unknown>;
  ui_schema: Record<string, unknown>;
  ir_json: Record<string, unknown>;
  diff_json: Record<string, unknown>;
  status: 'published';
  published_by: string;
  created_at: Generated<Timestamp>;
}

export interface WorkflowVersionsTable {
  id: Generated<string>;
  tenant_id: string;
  form_version_id: string;
  definition_json: Record<string, unknown>;
  created_at: Generated<Timestamp>;
}

export interface LabelBundlesTable {
  id: Generated<string>;
  tenant_id: string;
  form_version_id: string;
  lang: string;
  bundle_version: number;
  labels_json: Record<string, string>;
  created_at: Generated<Timestamp>;
}

export interface RouteRegistryTable {
  id: Generated<string>;
  tenant_id: string;
  form_version_id: string;
  form_code: string;
  routes_json: unknown[];
  openapi_json: Record<string, unknown>;
  created_at: Generated<Timestamp>;
}

export type SubmissionStatus =
  | 'SUBMITTED'
  | 'IN_REVIEW'
  | 'RETURNED'
  | 'APPROVED'
  | 'REJECTED';

export interface SubmissionsTable {
  id: Generated<string>;
  tenant_id: string;
  form_definition_id: string;
  form_version_id: string;
  workflow_version_id: string | null;
  reference_no: string;
  applicant_id: string;
  department_id: string | null;
  status: SubmissionStatus;
  current_level: number | null;
  return_level: number | null;
  current_revision_no: number;
  payload_jsonb: Record<string, unknown>;
  data_snapshots: Record<string, unknown>;
  created_at: Generated<Timestamp>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface SubmissionRevisionsTable {
  id: Generated<string>;
  tenant_id: string;
  submission_id: string;
  revision_no: number;
  form_version_id: string;
  payload_jsonb: Record<string, unknown>;
  submitted_by: string;
  created_at: Generated<Timestamp>;
}

export type WorkflowActionType = 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT';

export interface WorkflowActionsTable {
  id: Generated<string>;
  tenant_id: string;
  submission_id: string;
  level: number;
  action: WorkflowActionType;
  actor_id: string;
  remarks: string | null;
  from_status: string;
  to_status: string;
  created_at: Generated<Timestamp>;
}

export interface FormDraftsTable {
  id: Generated<string>;
  tenant_id: string;
  code: string;
  name: string;
  builder_model_json: Record<string, unknown>;
  workflow_json: Record<string, unknown> | null;
  labels_json: Record<string, unknown>;
  updated_by: string;
  created_at: Generated<Timestamp>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface SubmissionAttachmentsTable {
  id: Generated<string>;
  tenant_id: string;
  submission_id: string | null;
  form_code: string;
  field_key: string;
  storage_key: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_hex: string;
  uploaded_by: string;
  created_at: Generated<Timestamp>;
}

export type DatasourceKind = 'static_list' | 'csv' | 'rest';

export interface DatasourceDefinitionsTable {
  id: Generated<string>;
  tenant_id: string;
  code: string;
  name: string;
  kind: DatasourceKind;
  config_json: Record<string, unknown>;
  cache_ttl_seconds: number;
  status: 'active' | 'disabled';
  created_at: Generated<Timestamp>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export type PlanCode = 'starter' | 'growth' | 'enterprise';
export type SubscriptionStatus = 'active' | 'trialing' | 'past_due' | 'cancelled';
export type BillingCycle = 'monthly' | 'annual';
export type PaymentMethod = 'simulated_upi' | 'simulated_card' | 'free_tier' | 'manual_override';
export type ServiceRequestType =
  | 'custom_form_digitization'
  | 'workflow_setup'
  | 'private_deployment'
  | 'training';
export type ServiceRequestStatus = 'submitted' | 'in_review' | 'scheduled' | 'completed';

export interface SubscriptionPlansTable {
  id: Generated<string>;
  code: PlanCode;
  name: string;
  description: string;
  price_monthly_inr: number;
  max_forms: number;
  max_submissions_per_month: number;
  max_approval_levels: number;
  custom_branding_enabled: boolean;
  priority_support: boolean;
  is_active: boolean;
  created_at: Generated<Timestamp>;
}

export interface TenantSubscriptionsTable {
  id: Generated<string>;
  tenant_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  billing_cycle: BillingCycle;
  current_period_start: ColumnType<Date, Date | string | undefined, Date | string>;
  current_period_end: ColumnType<Date, Date | string, Date | string>;
  created_at: Generated<Timestamp>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface SubscriptionInvoicesTable {
  id: Generated<string>;
  tenant_id: string;
  subscription_id: string;
  invoice_number: string;
  plan_code: string;
  plan_name: string;
  amount_inr: number;
  currency: string;
  status: 'paid' | 'pending';
  payment_method: PaymentMethod;
  payment_reference: string;
  issued_at: Generated<Timestamp>;
}

export interface ServiceRequestsTable {
  id: Generated<string>;
  tenant_id: string;
  requested_by_user_id: string;
  service_type: ServiceRequestType;
  title: string;
  details: string;
  status: ServiceRequestStatus;
  admin_notes: string | null;
  created_at: Generated<Timestamp>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface TenantBrandingTable {
  id: Generated<string>;
  tenant_id: string;
  display_name: string | null;
  tagline: string | null;
  primary_color: Generated<string>;
  footer_text: string | null;
  logo_object_key: string | null;
  logo_mime_type: string | null;
  banner_object_key: string | null;
  banner_mime_type: string | null;
  login_cover_object_key: string | null;
  login_cover_mime_type: string | null;
  created_at: Generated<Timestamp>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface Database {
  tenants: TenantsTable;
  identities: IdentitiesTable;
  departments: DepartmentsTable;
  designations: DesignationsTable;
  memberships: MembershipsTable;
  refresh_tokens: RefreshTokensTable;
  audit_logs: AuditLogsTable;
  outbox: OutboxTable;
  ref_counters: RefCountersTable;
  form_definitions: FormDefinitionsTable;
  form_versions: FormVersionsTable;
  workflow_versions: WorkflowVersionsTable;
  label_bundles: LabelBundlesTable;
  route_registry: RouteRegistryTable;
  submissions: SubmissionsTable;
  submission_revisions: SubmissionRevisionsTable;
  workflow_actions: WorkflowActionsTable;
  form_drafts: FormDraftsTable;
  submission_attachments: SubmissionAttachmentsTable;
  datasource_definitions: DatasourceDefinitionsTable;
  subscription_plans: SubscriptionPlansTable;
  tenant_subscriptions: TenantSubscriptionsTable;
  subscription_invoices: SubscriptionInvoicesTable;
  service_requests: ServiceRequestsTable;
  tenant_branding: TenantBrandingTable;
}
