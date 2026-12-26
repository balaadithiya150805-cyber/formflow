import * as argon2 from 'argon2';
import type { PasswordHasher } from './ports';

export interface Argon2Options {
  memoryCost: number;
  timeCost: number;
  parallelism: number;
}

const MAX_PASSWORD_LENGTH = 128;

export class Argon2PasswordHasher implements PasswordHasher {
  constructor(private readonly options: Argon2Options) {}

  async hash(plain: string): Promise<string> {
    if (plain.length > MAX_PASSWORD_LENGTH) {
      throw new Error(`Password must not exceed ${MAX_PASSWORD_LENGTH} characters`);
    }
    return argon2.hash(plain, {
      type: argon2.argon2id,
      memoryCost: this.options.memoryCost,
      timeCost: this.options.timeCost,
      parallelism: this.options.parallelism,
    });
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    if (plain.length > MAX_PASSWORD_LENGTH) {
      return false;
    }
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }

  needsRehash(hash: string): boolean {
    return argon2.needsRehash(hash, {
      memoryCost: this.options.memoryCost,
      timeCost: this.options.timeCost,
      parallelism: this.options.parallelism,
    });
  }
}
