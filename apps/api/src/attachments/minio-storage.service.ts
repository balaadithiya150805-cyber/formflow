import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';

export function sanitizeAsciiFilename(name: string): string {
  const base = name.replace(/^.*[\\/]/, '');
  const ascii = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return ascii.slice(0, 120) || 'attachment';
}

function resolveMimeFromKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return 'application/octet-stream';
}

@Injectable()
export class MinioStorageService {
  private client: S3Client | null = null;
  private bucketReady = false;
  private warnedLocal = false;

  private useLocalDriver(): boolean {
    if (process.env.STORAGE_DRIVER === 'local') return true;
    if (process.env.STORAGE_DRIVER === 's3' || process.env.STORAGE_DRIVER === 'minio') {
      return false;
    }
    const hasEndpoint = Boolean(process.env.S3_ENDPOINT || process.env.MINIO_ENDPOINT);
    if (!hasEndpoint && process.env.NODE_ENV === 'production') {
      if (!this.warnedLocal) {
        this.warnedLocal = true;
        console.warn(
          '[FormFlow] No S3_ENDPOINT/MINIO_ENDPOINT configured — falling back to local filesystem storage.',
        );
      }
      return true;
    }
    return false;
  }

  private getLocalPath(storageKey: string): string {
    const baseDir = resolve(process.env.LOCAL_STORAGE_DIR ?? '/tmp/formflow-storage');
    const cleanKey = storageKey.replace(/^\/+/, '').replace(/\.\./g, '_');
    const fullPath = resolve(baseDir, cleanKey);
    if (!fullPath.startsWith(baseDir + sep) && fullPath !== baseDir) {
      throw new Error('Invalid storage key path');
    }
    return fullPath;
  }

  private getConfig() {
    const rawEndpoint = process.env.S3_ENDPOINT ?? process.env.MINIO_ENDPOINT ?? 'http://127.0.0.1:9000';
    const endpoint =
      process.env.S3_USE_SSL === 'true' && rawEndpoint.startsWith('http://')
        ? rawEndpoint.replace('http://', 'https://')
        : rawEndpoint;
    return {
      endpoint,
      accessKeyId:
        process.env.S3_ACCESS_KEY ?? process.env.MINIO_ACCESS_KEY ?? 'formflow_minio',
      secretAccessKey:
        process.env.S3_SECRET_KEY ?? process.env.MINIO_SECRET_KEY ?? 'formflow_minio_secret',
      bucket:
        process.env.S3_BUCKET ?? process.env.MINIO_BUCKET ?? 'formflow-attachments',
      region:
        process.env.S3_REGION ?? process.env.MINIO_REGION ?? 'us-east-1',
    };
  }

  private getClient(): S3Client {
    if (!this.client) {
      const cfg = this.getConfig();
      this.client = new S3Client({
        endpoint: cfg.endpoint,
        region: cfg.region,
        credentials: {
          accessKeyId: cfg.accessKeyId,
          secretAccessKey: cfg.secretAccessKey,
        },
        forcePathStyle: true,
      });
    }
    return this.client;
  }

  private async ensurePrivateBucket(): Promise<string> {
    const { bucket } = this.getConfig();
    if (this.bucketReady) return bucket;
    const s3 = this.getClient();
    try {
      await s3.send(new HeadBucketCommand({ Bucket: bucket }));
    } catch {
      await s3.send(new CreateBucketCommand({ Bucket: bucket }));
    }
    this.bucketReady = true;
    return bucket;
  }

  async putObject(storageKey: string, body: Buffer, mimeType: string): Promise<void> {
    if (this.useLocalDriver()) {
      const target = this.getLocalPath(storageKey);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, body);
      writeFileSync(`${target}.mime`, mimeType, 'utf8');
      return;
    }
    const bucket = await this.ensurePrivateBucket();
    await this.getClient().send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: body,
        ContentType: mimeType,
      }),
    );
  }

  async getPresignedDownloadUrl(
    storageKey: string,
    originalFilename: string,
    mimeType: string,
    expiresInSeconds = 120,
  ): Promise<string> {
    if (this.useLocalDriver()) {
      return `/api/v1/public/tenants/local/branding/logo?unsupported=true`;
    }
    const bucket = await this.ensurePrivateBucket();
    const safeName = sanitizeAsciiFilename(originalFilename);
    const cmd = new GetObjectCommand({
      Bucket: bucket,
      Key: storageKey,
      ResponseContentDisposition: `attachment; filename="${safeName}"`,
      ResponseContentType: mimeType,
    });
    return getSignedUrl(this.getClient(), cmd, { expiresIn: expiresInSeconds });
  }

  async getObject(storageKey: string): Promise<{ body: Buffer; contentType: string }> {
    if (this.useLocalDriver()) {
      const target = this.getLocalPath(storageKey);
      if (!existsSync(target)) {
        throw new Error(`Object not found for key ${storageKey}`);
      }
      const mimeFile = `${target}.mime`;
      const contentType = existsSync(mimeFile)
        ? readFileSync(mimeFile, 'utf8').trim() || resolveMimeFromKey(storageKey)
        : resolveMimeFromKey(storageKey);
      return {
        body: readFileSync(target),
        contentType,
      };
    }
    const bucket = await this.ensurePrivateBucket();
    const res = await this.getClient().send(
      new GetObjectCommand({ Bucket: bucket, Key: storageKey }),
    );
    const bytes = await res.Body?.transformToByteArray();
    if (!bytes) {
      throw new Error(`Empty object body for key ${storageKey}`);
    }
    return {
      body: Buffer.from(bytes),
      contentType: res.ContentType ?? 'application/octet-stream',
    };
  }

  async deleteObject(storageKey: string): Promise<void> {
    if (this.useLocalDriver()) {
      const target = this.getLocalPath(storageKey);
      rmSync(target, { force: true });
      rmSync(`${target}.mime`, { force: true });
      return;
    }
    const bucket = await this.ensurePrivateBucket();
    await this.getClient().send(
      new DeleteObjectCommand({ Bucket: bucket, Key: storageKey }),
    );
  }
}
