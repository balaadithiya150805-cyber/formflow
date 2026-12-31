# Deploying FormFlow on Render (Free Tier Blueprint)

FormFlow deploys as a **single Node.js Web Service** (`formflow-app`) backed by **Render Managed PostgreSQL 16** (`formflow-db`). In production, the NestJS API serves both `/api/v1/*` and the built React SPA (`apps/web/dist`).

## Option 1: One-Click Blueprint (`render.yaml`)

1. Push this repository to GitHub (or GitLab).
2. In the [Render Dashboard](https://dashboard.render.com/), click **New + -> Blueprint**.
3. Select your FormFlow repository and confirm — Render reads `render.yaml` and creates:
   - `formflow-db` (PostgreSQL 16, Free plan)
   - `formflow-app` (Node Web Service, Free plan)
4. Click **Apply**. On startup, `formflow-app`:
   - Runs migrations `001`–`011` cleanly against `DATABASE_URL`
   - Runs the idempotent seed (`RUN_SEED_ON_BOOT=true`) to create plans (`starter`, `growth`, `enterprise`) and demo accounts:
     - **Super Admin**: tenant `platform`, email `superadmin@formflow.io`, password `DemoUser!2026`
     - **Demo Tenant Admin**: tenant `alpha`, email `admin@alpha.gov.example`, password `DemoUser!2026`
     - **Demo Applicant**: tenant `alpha`, email `applicant@alpha.gov.example`, password `DemoUser!2026`
   - Serves the app at `https://<your-service>.onrender.com` with health check `/api/v1/health`.

## Option 2: Manual Web Service

- **Build Command**: `pnpm install --frozen-lockfile && pnpm build`
- **Start Command**: `pnpm --filter @formflow/api db:migrate && pnpm --filter @formflow/api db:seed && node apps/api/dist/main.js`
- **Health Check Path**: `/api/v1/health`
- **Required Env Vars**: `NODE_ENV=production`, `DATABASE_URL`, `DATABASE_SSL=true`, `RUN_SEED_ON_BOOT=true`, `ALLOW_EPHEMERAL_JWT=true`, `COOKIE_SECURE=true`, `STORAGE_DRIVER=local`, `LOCAL_STORAGE_DIR=/tmp/formflow-storage`.

## Optional: Persistent Object Storage (Cloudflare R2 / Supabase S3)

Render's free filesystem (`/tmp/formflow-storage`) resets on restart/redeploy. For permanent logo/banner/attachment persistence, add these environment variables on Render:

```env
STORAGE_DRIVER=s3
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
S3_REGION=auto
S3_ACCESS_KEY=<your-access-key>
S3_SECRET_KEY=<your-secret-key>
S3_BUCKET=formflow-assets
S3_USE_SSL=true
```

## Optional: Persistent Sessions Across Restarts

By default `render.yaml` sets `ALLOW_EPHEMERAL_JWT=true` so deploys boot immediately without pasting multi-line PEM keys. To keep user JWT sessions valid across redeploys, generate an RS256 keypair and set:

- `JWT_PRIVATE_KEY_PEM`
- `JWT_PUBLIC_KEY_PEM`
- `ALLOW_EPHEMERAL_JWT=false`

## Optional: Redis & SMTP

- `REDIS_URL` — enables Redis caching for `x-datasource` connectors (gracefully disabled when unset).
- `SMTP_HOST` / `SMTP_PORT` — reserved for email notifications (logs a warning when unset).
