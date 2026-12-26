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
  updated_at: Generated<Timestamp>;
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
  created_at: Generated<Timestamp>;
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
}
