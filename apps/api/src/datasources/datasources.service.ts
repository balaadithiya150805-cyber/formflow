import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Kysely } from 'kysely';
import { appendAuditEventInTx } from '../audit/audit-writer';
import type { AccessTokenClaims } from '../auth/jwt-token.service';
import { withTenantContext } from '../db/tenant-context';
import type { Database, DatasourceKind } from '../db/types';
import { RedisCacheService } from './redis-cache.service';
import { assertSafeDatasourceUrl, safeFetchDatasourceJson } from './ssrf-guard';

export const DATASOURCES_TOKENS = {
  APP_DB: 'FORMFLOW_DB',
} as const;

export interface DatasourceOption {
  value: string;
  label: string;
}

export interface DatasourceInput {
  code: string;
  name: string;
  kind: DatasourceKind;
  config: Record<string, unknown>;
  cacheTtlSeconds: number;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

function stripCsvFormulaPrefix(text: string): string {
  const trimmed = text.trim();
  if (/^[=+\-@]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

function parseCsvOptions(csvText: string): DatasourceOption[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const startIdx = lines[0]!.toLowerCase().startsWith('value,') ? 1 : 0;
  const out: DatasourceOption[] = [];
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i]!;
    const commaIdx = line.indexOf(',');
    if (commaIdx === -1) {
      const val = stripCsvFormulaPrefix(line);
      out.push({ value: val, label: val });
    } else {
      const val = stripCsvFormulaPrefix(line.slice(0, commaIdx));
      const label = stripCsvFormulaPrefix(line.slice(commaIdx + 1));
      if (val) out.push({ value: val, label: label || val });
    }
  }
  return out;
}

function normalizeRestOptions(
  raw: unknown,
  valueField = 'value',
  labelField = 'label',
): DatasourceOption[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'object' && raw !== null && Array.isArray((raw as Record<string, unknown>).items)
      ? ((raw as Record<string, unknown>).items as unknown[])
      : [];

  const out: DatasourceOption[] = [];
  for (const item of arr) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const v = rec[valueField];
    const l = rec[labelField];
    if (v === undefined || v === null) continue;
    out.push({
      value: String(v),
      label: l !== undefined && l !== null ? String(l) : String(v),
    });
  }
  return out;
}

@Injectable()
export class DatasourcesService {
  constructor(
    @Inject(DATASOURCES_TOKENS.APP_DB) private readonly appDb: Kysely<Database>,
    private readonly cache: RedisCacheService,
  ) {}

  private cacheKey(tenantId: string, code: string): string {
    return `ff:ds:${tenantId}:${code}`;
  }

  async list(tenantId: string) {
    return withTenantContext(this.appDb, tenantId, (trx) =>
      trx
        .selectFrom('datasource_definitions')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .orderBy('code', 'asc')
        .execute(),
    );
  }

  async create(actor: AccessTokenClaims, input: DatasourceInput) {
    if (input.kind === 'rest') {
      const url = input.config.url;
      if (typeof url !== 'string') {
        throw new BadRequestException({ code: 'E_VALIDATION', message: 'REST datasource requires config.url' });
      }
      await assertSafeDatasourceUrl(url);
    }

    try {
      const created = await withTenantContext(this.appDb, actor.tenantId, async (trx) => {
        const row = await trx
          .insertInto('datasource_definitions')
          .values({
            tenant_id: actor.tenantId,
            code: input.code,
            name: input.name,
            kind: input.kind,
            config_json: input.config,
            cache_ttl_seconds: input.cacheTtlSeconds,
            status: 'active',
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        await appendAuditEventInTx(trx, {
          tenantId: actor.tenantId,
          actorId: actor.sub,
          actorRole: actor.role,
          action: 'datasource.created',
          entityType: 'datasource_definition',
          entityId: row.id,
          payload: { code: input.code, kind: input.kind },
        });
        return row;
      });
      await this.cache.del(this.cacheKey(actor.tenantId, input.code));
      return created;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({
          code: 'E_DATASOURCE_EXISTS',
          message: `Datasource '${input.code}' already exists in tenant`,
        });
      }
      throw err;
    }
  }

  async update(actor: AccessTokenClaims, id: string, input: Omit<DatasourceInput, 'code'>) {
    if (input.kind === 'rest') {
      const url = input.config.url;
      if (typeof url !== 'string') {
        throw new BadRequestException({ code: 'E_VALIDATION', message: 'REST datasource requires config.url' });
      }
      await assertSafeDatasourceUrl(url);
    }

    const updated = await withTenantContext(this.appDb, actor.tenantId, async (trx) => {
      const row = await trx
        .updateTable('datasource_definitions')
        .set({
          name: input.name,
          kind: input.kind,
          config_json: input.config,
          cache_ttl_seconds: input.cacheTtlSeconds,
          updated_at: new Date(),
        })
        .where('id', '=', id)
        .where('tenant_id', '=', actor.tenantId)
        .returningAll()
        .executeTakeFirst();

      if (!row) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Datasource not found' });
      }

      await appendAuditEventInTx(trx, {
        tenantId: actor.tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'datasource.updated',
        entityType: 'datasource_definition',
        entityId: row.id,
        payload: { code: row.code, kind: input.kind },
      });
      return row;
    });

    await this.cache.del(this.cacheKey(actor.tenantId, updated.code));
    return updated;
  }

  async remove(actor: AccessTokenClaims, id: string) {
    const deleted = await withTenantContext(this.appDb, actor.tenantId, async (trx) => {
      const row = await trx
        .deleteFrom('datasource_definitions')
        .where('id', '=', id)
        .where('tenant_id', '=', actor.tenantId)
        .returning(['id', 'code'])
        .executeTakeFirst();

      if (!row) {
        throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Datasource not found' });
      }

      await appendAuditEventInTx(trx, {
        tenantId: actor.tenantId,
        actorId: actor.sub,
        actorRole: actor.role,
        action: 'datasource.deleted',
        entityType: 'datasource_definition',
        entityId: row.id,
        payload: { code: row.code },
      });
      return row;
    });

    await this.cache.del(this.cacheKey(actor.tenantId, deleted.code));
    return { deleted: true, id: deleted.id };
  }

  async getOptions(
    tenantId: string,
    code: string,
    overrides?: { valueField?: string; labelField?: string },
  ): Promise<{ options: DatasourceOption[]; cacheHit: boolean }> {
    const key = this.cacheKey(tenantId, code);
    const cached = await this.cache.getJson<DatasourceOption[]>(key);
    if (cached && !overrides?.valueField && !overrides?.labelField) {
      return { options: cached, cacheHit: true };
    }

    const def = await withTenantContext(this.appDb, tenantId, (trx) =>
      trx
        .selectFrom('datasource_definitions')
        .selectAll()
        .where('tenant_id', '=', tenantId)
        .where('code', '=', code)
        .where('status', '=', 'active')
        .executeTakeFirst(),
    );

    if (!def) {
      throw new NotFoundException({ code: 'E_NOT_FOUND', message: 'Datasource not found' });
    }

    const cfg = def.config_json ?? {};
    let options: DatasourceOption[] = [];

    if (def.kind === 'static_list') {
      const rawItems = Array.isArray(cfg.items) ? cfg.items : [];
      options = rawItems
        .filter((i): i is Record<string, unknown> => typeof i === 'object' && i !== null)
        .map((i) => ({
          value: String(i.value ?? ''),
          label: String(i.label ?? i.value ?? ''),
        }))
        .filter((o) => o.value.length > 0);
    } else if (def.kind === 'csv') {
      const csvText = typeof cfg.csv === 'string' ? cfg.csv : '';
      options = parseCsvOptions(csvText);
    } else if (def.kind === 'rest') {
      const url = typeof cfg.url === 'string' ? cfg.url : '';
      const rawJson = await safeFetchDatasourceJson(url);
      const vf = overrides?.valueField ?? (typeof cfg.valueField === 'string' ? cfg.valueField : 'value');
      const lf = overrides?.labelField ?? (typeof cfg.labelField === 'string' ? cfg.labelField : 'label');
      options = normalizeRestOptions(rawJson, vf, lf);
    }

    if (!overrides?.valueField && !overrides?.labelField) {
      await this.cache.setJson(key, options, def.cache_ttl_seconds);
    }

    return { options, cacheHit: false };
  }
}
