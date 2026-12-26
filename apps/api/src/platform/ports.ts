import type { Transaction } from 'kysely';
import type { Database } from '../db/types';

export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(hash: string, plain: string): Promise<boolean>;
  needsRehash(hash: string): boolean;
}

export interface EventPublisher {
  publishInTx(
    trx: Transaction<Database>,
    event: { tenantId: string; type: string; payload: Record<string, unknown> },
  ): Promise<void>;
}

export interface Cache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface FileStore {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

export interface Mailer {
  send(message: { to: string; subject: string; text: string }): Promise<void>;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  nextUuid(): string;
}
