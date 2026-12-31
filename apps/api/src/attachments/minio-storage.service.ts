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

@Injectable()
export class MinioStorageService {
  private client: S3Client | null = null;
  private bucketReady = false;

  private getConfig() {
    return {
      endpoint: process.env.MINIO_ENDPOINT ?? 'http://127.0.0.1:9000',
      accessKeyId: process.env.MINIO_ACCESS_KEY ?? 'formflow_minio',
      secretAccessKey: process.env.MINIO_SECRET_KEY ?? 'formflow_minio_secret',
      bucket: process.env.MINIO_BUCKET ?? 'formflow-attachments',
      region: process.env.MINIO_REGION ?? 'us-east-1',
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
    const bucket = await this.ensurePrivateBucket();
    await this.getClient().send(
      new DeleteObjectCommand({ Bucket: bucket, Key: storageKey }),
    );
  }
}
