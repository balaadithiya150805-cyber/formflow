import { generateKeyPairSync } from 'node:crypto';
import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Kysely, PostgresDialect } from 'kysely';
import { createPgPool, getAppDbUrl, getDdlDbUrl } from './db/pg-pool';
import { AuditController } from './audit/audit.controller';
import { AuditService } from './audit/audit.service';
import { AttachmentsController } from './attachments/attachments.controller';
import { AttachmentsService } from './attachments/attachments.service';
import { MinioStorageService } from './attachments/minio-storage.service';
import { AuthController, AUTH_TOKENS } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { JwtTokenService } from './auth/jwt-token.service';
import { RefreshTokenService } from './auth/refresh-token.service';
import { BillingController } from './billing/billing.controller';
import { BillingService } from './billing/billing.service';
import { BrandingController } from './branding/branding.controller';
import { BrandingService } from './branding/branding.service';
import { DatasourcesController } from './datasources/datasources.controller';
import { DatasourcesService } from './datasources/datasources.service';
import { RedisCacheService } from './datasources/redis-cache.service';
import type { Database } from './db/types';
import { Argon2PasswordHasher } from './platform/argon2-password-hasher';
import { RuntimeFormsController } from './runtime-forms/runtime-forms.controller';
import { RuntimeFormsService } from './runtime-forms/runtime-forms.service';
import { SchemaHubController } from './schema-hub/schema-hub.controller';
import { SCHEMA_HUB_TOKENS, SchemaHubService } from './schema-hub/schema-hub.service';
import { FormStudioController } from './studio/studio.controller';
import { FormStudioService } from './studio/studio.service';
import { SuperAdminController } from './super-admin/super-admin.controller';
import { SuperAdminService } from './super-admin/super-admin.service';
import { WorkflowController } from './workflow/workflow.controller';
import { WorkflowService } from './workflow/workflow.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Get()
  getHealth(): { status: string } {
    return { status: 'ok' };
  }
}

function getJwtConfig() {
  if (process.env.JWT_PRIVATE_KEY_PEM && process.env.JWT_PUBLIC_KEY_PEM) {
    return {
      privateKeyPem: process.env.JWT_PRIVATE_KEY_PEM.replace(/\\n/g, '\n'),
      publicKeyPem: process.env.JWT_PUBLIC_KEY_PEM.replace(/\\n/g, '\n'),
      keyId: process.env.JWT_KEY_ID ?? 'formflow-1',
      accessTtlSeconds: Number(process.env.JWT_ACCESS_TTL_SECONDS ?? 900),
    };
  }
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_EPHEMERAL_JWT !== 'true') {
    throw new Error(
      'JWT_PRIVATE_KEY_PEM and JWT_PUBLIC_KEY_PEM are required in production (or set ALLOW_EPHEMERAL_JWT=true for ephemeral staging keys)',
    );
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn(
      '[FormFlow] Generating ephemeral RSA JWT keys for staging. Set JWT_PRIVATE_KEY_PEM and JWT_PUBLIC_KEY_PEM for persistent sessions across restarts.',
    );
  }
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return {
    privateKeyPem: privateKey,
    publicKeyPem: publicKey,
    keyId: 'formflow-dev-ephemeral',
    accessTtlSeconds: 900,
  };
}

@Module({
  controllers: [
    HealthController,
    AuthController,
    SchemaHubController,
    RuntimeFormsController,
    WorkflowController,
    AuditController,
    FormStudioController,
    AttachmentsController,
    DatasourcesController,
    BillingController,
    BrandingController,
    SuperAdminController,
  ],
  providers: [
    {
      provide: AUTH_TOKENS.DB,
      useFactory: () => {
        const url = getAppDbUrl();
        return new Kysely<Database>({
          dialect: new PostgresDialect({ pool: createPgPool(url) }),
        });
      },
    },
    {
      provide: SCHEMA_HUB_TOKENS.DDL_DB,
      useFactory: () => {
        const url = getDdlDbUrl();
        return new Kysely<Database>({
          dialect: new PostgresDialect({ pool: createPgPool(url) }),
        });
      },
    },
    {
      provide: AUTH_TOKENS.HASHER,
      useFactory: () =>
        new Argon2PasswordHasher({
          memoryCost: Number(process.env.ARGON2_MEMORY_KIB ?? 19456),
          timeCost: Number(process.env.ARGON2_TIME_COST ?? 2),
          parallelism: Number(process.env.ARGON2_PARALLELISM ?? 1),
        }),
    },
    {
      provide: AUTH_TOKENS.JWT,
      useFactory: () => new JwtTokenService(getJwtConfig()),
    },
    {
      provide: AUTH_TOKENS.REFRESH,
      inject: [AUTH_TOKENS.DB],
      useFactory: (db: Kysely<Database>) =>
        new RefreshTokenService(db, Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 7)),
    },
    AuthGuard,
    SchemaHubService,
    RuntimeFormsService,
    WorkflowService,
    AuditService,
    FormStudioService,
    MinioStorageService,
    AttachmentsService,
    RedisCacheService,
    DatasourcesService,
    BillingService,
    BrandingService,
    SuperAdminService,
  ],
})
export class AppModule {}
