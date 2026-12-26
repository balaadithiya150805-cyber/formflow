import { quoteIdent } from './identifiers.js';
import type { SchemaDiff } from './diff.js';
import type { FormIR, IrField } from './ir.js';

export interface RouteMetadata {
  method: 'GET' | 'POST' | 'PUT';
  path: string;
  operationId: string;
}

export interface PublishPlan {
  ir: FormIR;
  diff: SchemaDiff;
  ddl: string[];
  routes: RouteMetadata[];
  openApi: {
    openapi: '3.0.3';
    paths: Record<string, Record<string, unknown>>;
  };
}

function sqlType(field: IrField): string {
  switch (field.type) {
    case 'string':
      return `varchar(${field.maxLength ?? 255})`;
    case 'uuid':
      return 'uuid';
    case 'number':
      return `numeric(${field.precision ?? 14},${field.scale ?? 2})`;
    case 'integer':
      return 'integer';
    case 'boolean':
      return 'boolean';
    case 'date':
      return 'date';
    case 'date-time':
      return 'timestamptz';
    case 'enum':
      return 'text';
  }
}

function columnDefinition(field: IrField): string {
  const parts: string[] = [quoteIdent(field.column), sqlType(field)];
  if (field.required) {
    parts.push('NOT NULL');
  }
  if (field.type === 'enum' && field.enumValues) {
    const escaped = field.enumValues.map((v) => `'${v.replace(/'/g, "''")}'`).join(', ');
    parts.push(`CHECK (${quoteIdent(field.column)} IN (${escaped}))`);
  }
  if (field.relation) {
    parts.push(
      `REFERENCES "public".${quoteIdent(field.relation.table)}(${quoteIdent(field.relation.column)})`,
    );
  }
  return parts.join(' ');
}

function rlsAndGrantsForTable(tableName: string): string[] {
  const fq = `"forms".${quoteIdent(tableName)}`;
  return [
    `ALTER TABLE ${fq} ENABLE ROW LEVEL SECURITY;`,
    `ALTER TABLE ${fq} FORCE ROW LEVEL SECURITY;`,
    `CREATE POLICY "tenant_isolation" ON ${fq} USING ("tenant_id" = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) WITH CHECK ("tenant_id" = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);`,
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ${fq} TO "formflow_app";`,
  ];
}

function buildCreateTableStatements(ir: FormIR): string[] {
  const stmts: string[] = [];
  const mainFq = `"forms".${quoteIdent(ir.physicalTable)}`;

  const mainCols = [
    `"id" uuid PRIMARY KEY DEFAULT gen_random_uuid()`,
    `"tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id")`,
    `"submission_id" uuid NOT NULL`,
    `"revision_no" integer NOT NULL DEFAULT 1`,
    `"created_at" timestamptz NOT NULL DEFAULT now()`,
    ...ir.fields.map(columnDefinition),
  ];

  stmts.push(`CREATE TABLE ${mainFq} (\n  ${mainCols.join(',\n  ')}\n);`);
  stmts.push(
    `CREATE INDEX ${quoteIdent(`idx_${ir.physicalTable}_tenant`)} ON ${mainFq} ("tenant_id", "submission_id");`,
  );
  stmts.push(...rlsAndGrantsForTable(ir.physicalTable));

  for (const group of ir.childGroups) {
    const childFq = `"forms".${quoteIdent(group.tableName)}`;
    const childCols = [
      `"id" uuid PRIMARY KEY DEFAULT gen_random_uuid()`,
      `"tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id")`,
      `"parent_id" uuid NOT NULL REFERENCES ${mainFq}("id") ON DELETE CASCADE`,
      `"created_at" timestamptz NOT NULL DEFAULT now()`,
      ...group.fields.map(columnDefinition),
    ];
    stmts.push(`CREATE TABLE ${childFq} (\n  ${childCols.join(',\n  ')}\n);`);
    stmts.push(
      `CREATE INDEX ${quoteIdent(`idx_${group.tableName}_parent`)} ON ${childFq} ("tenant_id", "parent_id");`,
    );
    stmts.push(...rlsAndGrantsForTable(group.tableName));
  }

  return stmts;
}

function buildAdditiveStatements(prev: FormIR, next: FormIR, diff: SchemaDiff): string[] {
  const stmts: string[] = [];
  const fq = `"forms".${quoteIdent(next.physicalTable)}`;
  const nextFieldMap = new Map(next.fields.map((f) => [f.key, f]));

  for (const change of diff.changes) {
    const key = change.path.replace('/properties/', '');
    const field = nextFieldMap.get(key);

    if (change.kind === 'add_optional_field' && field) {
      stmts.push(`ALTER TABLE ${fq} ADD COLUMN ${columnDefinition(field)};`);
    } else if ((change.kind === 'widen_length' || change.kind === 'widen_precision') && field) {
      stmts.push(
        `ALTER TABLE ${fq} ALTER COLUMN ${quoteIdent(field.column)} TYPE ${sqlType(field)};`,
      );
    } else if (change.kind === 'add_child_group') {
      const group = next.childGroups.find((g) => g.key === key);
      if (group) {
        const childFq = `"forms".${quoteIdent(group.tableName)}`;
        const childCols = [
          `"id" uuid PRIMARY KEY DEFAULT gen_random_uuid()`,
          `"tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id")`,
          `"parent_id" uuid NOT NULL REFERENCES ${fq}("id") ON DELETE CASCADE`,
          `"created_at" timestamptz NOT NULL DEFAULT now()`,
          ...group.fields.map(columnDefinition),
        ];
        stmts.push(`CREATE TABLE ${childFq} (\n  ${childCols.join(',\n  ')}\n);`);
        stmts.push(...rlsAndGrantsForTable(group.tableName));
      }
    }
  }

  void prev;
  return stmts;
}

export function buildPublishPlan(
  ir: FormIR,
  diff: SchemaDiff,
  previous?: FormIR,
): PublishPlan {
  const ddl =
    diff.classification === 'safe' && previous
      ? buildAdditiveStatements(previous, ir, diff)
      : buildCreateTableStatements(ir);

  const code = ir.formCode;
  const routes: RouteMetadata[] = [
    { method: 'GET', path: `/api/v1/forms/${code}/schema`, operationId: `get_${code}_schema` },
    { method: 'POST', path: `/api/v1/forms/${code}/submissions`, operationId: `create_${code}_submission` },
    { method: 'GET', path: `/api/v1/forms/${code}/submissions/mine`, operationId: `list_${code}_mine` },
    {
      method: 'PUT',
      path: `/api/v1/forms/${code}/submissions/:id/resubmit`,
      operationId: `resubmit_${code}`,
    },
    { method: 'GET', path: `/api/v1/forms/${code}/records`, operationId: `list_${code}_records` },
  ];

  const openApi = {
    openapi: '3.0.3' as const,
    paths: {
      [`/api/v1/forms/${code}/schema`]: {
        get: { summary: `Get schema for ${ir.name}`, operationId: `get_${code}_schema` },
      },
      [`/api/v1/forms/${code}/submissions`]: {
        post: { summary: `Submit ${ir.name}`, operationId: `create_${code}_submission` },
      },
      [`/api/v1/forms/${code}/submissions/mine`]: {
        get: { summary: `List own submissions for ${ir.name}`, operationId: `list_${code}_mine` },
      },
      [`/api/v1/forms/${code}/records`]: {
        get: { summary: `Query records for ${ir.name}`, operationId: `list_${code}_records` },
      },
    },
  };

  return { ir, diff, ddl, routes, openApi };
}
