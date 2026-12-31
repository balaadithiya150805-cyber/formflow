import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisCacheService implements OnModuleDestroy {
  private client: Redis | null = null;
  private warnedMissing = false;

  private getClient(): Redis | null {
    const url = process.env.REDIS_URL;
    if (!url) {
      if (!this.warnedMissing && process.env.NODE_ENV === 'production') {
        this.warnedMissing = true;
        console.warn('[FormFlow] REDIS_URL not configured — caching is disabled.');
      }
      return null;
    }
    if (!this.client) {
      this.client = new Redis(url, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
    }
    return this.client;
  }

  async getJson<T>(key: string): Promise<T | null> {
    const redis = this.getClient();
    if (!redis) return null;
    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      const raw = await redis.get(key);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const redis = this.getClient();
    if (!redis) return;
    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch {
      // Cache write failure is non-fatal
    }
  }

  async del(key: string): Promise<void> {
    const redis = this.getClient();
    if (!redis) return;
    try {
      if (redis.status === 'wait') {
        await redis.connect();
      }
      await redis.del(key);
    } catch {
      // Cache invalidation failure is non-fatal
    }
  }

  onModuleDestroy(): void {
    if (this.client) {
      this.client.disconnect();
      this.client = null;
    }
  }
}
