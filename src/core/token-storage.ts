import * as fs from 'fs';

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
}

function calculateExpiryTimestamp(expiresIn: number): number {
  const safeSeconds = expiresIn > 60 ? expiresIn - 60 : Math.max(0.1, expiresIn * 0.9);
  return Date.now() + Math.floor(safeSeconds * 1000);
}

export class MemoryTokenStorage implements TokenStorage {
  private token: string | null = null;
  private expiry: number | null = null;

  set(token: string, expiresIn: number): void {
    this.token = token;
    this.expiry = calculateExpiryTimestamp(expiresIn);
  }

  get(): string | null {
    if (this.token && this.isValid()) {
      return this.token;
    }
    return null;
  }

  clear(): void {
    this.token = null;
    this.expiry = null;
  }

  isValid(): boolean {
    return this.token !== null && this.expiry !== null && Date.now() < this.expiry;
  }

  getExpiry(): number | null {
    return this.expiry;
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
  private readonly client: RedisClientLike;

  constructor(redisClient: RedisClientLike, options: { keyPrefix?: string } = {}) {
    this.client = redisClient;
    this.keyPrefix = options.keyPrefix || 'mpesa:token';
  }

  async set(token: string, expiresIn: number): Promise<void> {
    const key = `${this.keyPrefix}:access_token`;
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
    const key = `${this.keyPrefix}:access_token`;
    return await this.client.get(key);
  }

  async clear(): Promise<void> {
    const key = `${this.keyPrefix}:access_token`;
    await this.client.del(key);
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
  private collection: MongoCollectionLike;

  constructor(mongoCollection: MongoCollectionLike) {
    super();
    this.collection = mongoCollection;
  }

  async set(token: string, expiresIn: number): Promise<void> {
    await this.collection.updateOne(
      { _id: 'mpesa_access_token' },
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
      _id: 'mpesa_access_token',
      expiresAt: { $gt: new Date() },
    });

    return doc?.token || null;
  }

  async clear(): Promise<void> {
    await this.collection.deleteOne({ _id: 'mpesa_access_token' });
  }
}
