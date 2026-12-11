import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { MpesaEnvironment } from './types';

/**
 * Generates an opaque, one-way scope key from `environment` and `consumerKey`
 * so shared token stores never leak plaintext consumer keys in Redis/MongoDB/file keys.
 */
export function createTokenStorageScope(
  environment: MpesaEnvironment,
  consumerKey: string,
): string {
  const hash = crypto.createHash('sha256').update(consumerKey).digest('hex').slice(0, 16);
  return `${environment}:${hash}`;
}

/**
 * Token Storage Interface
 * Implement this interface to create custom token storage adapters
 */
export interface TokenStorage {
  set(token: string, expiresIn: number): Promise<void> | void;

  /**
   * Retrieve the stored access token
   * @returns The token if available and not expired, null otherwise
   */
  get(): Promise<string | null> | string | null;

  clear(): Promise<void> | void;

  /**
   * Check if token exists and is valid
   */
  isValid(): Promise<boolean> | boolean;

  /**
   * Optional multi-tenant scoping hook. Built-in adapters implement this so
   * multiple tenants sharing one storage backend never overwrite each other's tokens.
   */
  withScope?(scope: string): TokenStorage;
}

function calculateExpiryTimestamp(expiresIn: number): number {
  const safeSeconds = expiresIn > 60 ? expiresIn - 60 : Math.max(0.1, expiresIn * 0.9);
  return Date.now() + Math.floor(safeSeconds * 1000);
}

export class MemoryTokenStorage implements TokenStorage {
  private readonly entries: Map<string, { token: string; expiry: number }>;
  private readonly scopeKey: string;

  constructor(
    entries: Map<string, { token: string; expiry: number }> = new Map(),
    scopeKey: string = 'default',
  ) {
    this.entries = entries;
    this.scopeKey = scopeKey;
  }

  withScope(scope: string): TokenStorage {
    return new MemoryTokenStorage(this.entries, scope);
  }

  set(token: string, expiresIn: number): void {
    this.entries.set(this.scopeKey, {
      token,
      expiry: calculateExpiryTimestamp(expiresIn),
    });
  }

  get(): string | null {
    const entry = this.entries.get(this.scopeKey);
    if (entry && Date.now() < entry.expiry) {
      return entry.token;
    }
    return null;
  }

  clear(): void {
    this.entries.delete(this.scopeKey);
  }

  isValid(): boolean {
    const entry = this.entries.get(this.scopeKey);
    return entry !== undefined && Date.now() < entry.expiry;
  }

  getExpiry(): number | null {
    return this.entries.get(this.scopeKey)?.expiry ?? null;
  }
}

export interface RedisClientLike {
  setex?(key: string, seconds: number, value: string): Promise<unknown>;
  setEx?(key: string, seconds: number, value: string): Promise<unknown>;
  set?(key: string, value: string, options?: { EX?: number }): Promise<unknown>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<unknown>;
}

/**
 * Redis Token Storage
 * Stores tokens in Redis for distributed systems
 * Requires: redis or ioredis package
 */
export class RedisTokenStorage implements TokenStorage {
  private readonly keyPrefix: string;
  private readonly scope?: string;
  private readonly client: RedisClientLike;

  constructor(redisClient: RedisClientLike, options: { keyPrefix?: string; scope?: string } = {}) {
    this.client = redisClient;
    this.keyPrefix = options.keyPrefix || 'mpesa:token';
    this.scope = options.scope;
  }

  withScope(scope: string): TokenStorage {
    return new RedisTokenStorage(this.client, {
      keyPrefix: this.keyPrefix,
      scope,
    });
  }

  private getStorageKey(): string {
    return this.scope
      ? `${this.keyPrefix}:${this.scope}:access_token`
      : `${this.keyPrefix}:access_token`;
  }

  async set(token: string, expiresIn: number): Promise<void> {
    const key = this.getStorageKey();
    const ttl = Math.max(1, Math.floor(expiresIn - 60));

    if (typeof this.client.setex === 'function') {
      await this.client.setex(key, ttl, token);
    } else if (typeof this.client.setEx === 'function') {
      await this.client.setEx(key, ttl, token);
    } else if (typeof this.client.set === 'function') {
      await this.client.set(key, token, { EX: ttl });
    } else {
      throw new Error('Redis client does not implement setex, setEx, or set');
    }
  }

  async get(): Promise<string | null> {
    return await this.client.get(this.getStorageKey());
  }

  async clear(): Promise<void> {
    await this.client.del(this.getStorageKey());
  }

  async isValid(): Promise<boolean> {
    const token = await this.get();
    return token !== null;
  }
}

/**
 * File System Token Storage
 * Stores tokens in a JSON file
 * Useful for development/testing
 */
export class FileTokenStorage implements TokenStorage {
  private readonly filePath: string;

  constructor(filePath: string = '.mpesa-token.json') {
    this.filePath = filePath;
  }

  withScope(scope: string): TokenStorage {
    const dir = path.dirname(this.filePath);
    const ext = path.extname(this.filePath) || '.json';
    const base = path.basename(this.filePath, ext);
    const safeScope = scope.replace(/[^a-zA-Z0-9_-]/g, '_');
    return new FileTokenStorage(path.join(dir, `${base}.${safeScope}${ext}`));
  }

  set(token: string, expiresIn: number): void {
    const data = {
      token,
      expiry: calculateExpiryTimestamp(expiresIn),
    };
    fs.writeFileSync(this.filePath, JSON.stringify(data), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  }

  get(): string | null {
    try {
      if (!fs.existsSync(this.filePath)) {
        return null;
      }
      const data = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as {
        token?: string;
        expiry?: number;
      };
      if (data.token && data.expiry && Date.now() < data.expiry) {
        return data.token;
      }
      return null;
    } catch {
      return null;
    }
  }

  clear(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        fs.unlinkSync(this.filePath);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  isValid(): boolean {
    return this.get() !== null;
  }
}

/**
 * Database Token Storage Example (Abstract)
 * Extend this for MySQL, PostgreSQL, MongoDB, etc.
 */
export abstract class DatabaseTokenStorage implements TokenStorage {
  protected abstract tableName: string;

  abstract set(token: string, expiresIn: number): Promise<void>;
  abstract get(): Promise<string | null>;
  abstract clear(): Promise<void>;

  async isValid(): Promise<boolean> {
    const token = await this.get();
    return token !== null;
  }
}

export interface MongoCollectionLike {
  updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
  findOne(query: Record<string, unknown>): Promise<{ token?: string } | null>;
  deleteOne(filter: Record<string, unknown>): Promise<unknown>;
}

export class MongoDBTokenStorage extends DatabaseTokenStorage {
  protected tableName = 'mpesa_tokens';
  private readonly collection: MongoCollectionLike;
  private readonly documentId: string;

  constructor(mongoCollection: MongoCollectionLike, scope?: string) {
    super();
    this.collection = mongoCollection;
    this.documentId = scope ? `mpesa_access_token:${scope}` : 'mpesa_access_token';
  }

  withScope(scope: string): TokenStorage {
    return new MongoDBTokenStorage(this.collection, scope);
  }

  async set(token: string, expiresIn: number): Promise<void> {
    await this.collection.updateOne(
      { _id: this.documentId },
      {
        $set: {
          token,
          expiresAt: new Date(calculateExpiryTimestamp(expiresIn)),
        },
      },
      { upsert: true },
    );
  }

  async get(): Promise<string | null> {
    const doc = await this.collection.findOne({
      _id: this.documentId,
      expiresAt: { $gt: new Date() },
    });

    return doc?.token || null;
  }

  async clear(): Promise<void> {
    await this.collection.deleteOne({ _id: this.documentId });
  }
}
