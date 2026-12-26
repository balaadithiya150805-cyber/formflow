import { randomUUID } from 'node:crypto';
import type { Transaction } from 'kysely';
import type { Database } from '../db/types';
import type { Cache, Clock, EventPublisher, IdGenerator, Mailer } from './ports';

export class OutboxEventPublisher implements EventPublisher {
  async publishInTx(
    trx: Transaction<Database>,
    event: { tenantId: string; type: string; payload: Record<string, unknown> },
  ): Promise<void> {
    await trx
      .insertInto('outbox')
      .values({
        tenant_id: event.tenantId,
        type: event.type,
        payload: event.payload,
      })
      .execute();
  }
}

export class InMemoryLruCache implements Cache {
  private readonly store = new Map<string, { value: unknown; expiresAt: number }>();

  constructor(private readonly maxEntries = 500) {}

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlMs: number): Promise<void> {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

export class NoopLoggerMailer implements Mailer {
  async send(_message: { to: string; subject: string; text: string }): Promise<void> {
    // Email delivery is deferred beyond MVP-A; intentionally no-op.
  }
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export class CryptoIdGenerator implements IdGenerator {
  nextUuid(): string {
    return randomUUID();
  }
}
