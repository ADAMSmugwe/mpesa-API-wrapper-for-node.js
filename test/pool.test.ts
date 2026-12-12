/**
 * Tests for Multi-Tenant Token Isolation and MpesaClientPool
 */

import { AxiosInstance } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import Mpesa, {
  MpesaClientPool,
  MemoryTokenStorage,
  RedisTokenStorage,
  MongoDBTokenStorage,
  FileTokenStorage,
  createTokenStorageScope,
  MissingConfigError,
  ValidationError,
} from '../src/index';

describe('Multi-Tenant Token Isolation & MpesaClientPool', () => {
  describe('createTokenStorageScope', () => {
    it('should produce deterministic environment-prefixed SHA-256 scope without raw consumerKey', () => {
      const secretKey = 'tenant_alpha_raw_consumer_key_999';
      const sandboxScope = createTokenStorageScope('sandbox', secretKey);
      const prodScope = createTokenStorageScope('production', secretKey);

      expect(sandboxScope).toMatch(/^sandbox:[0-9a-f]{16}$/);
      expect(prodScope).toMatch(/^production:[0-9a-f]{16}$/);
      expect(sandboxScope).not.toBe(prodScope);
      expect(sandboxScope).toBe(createTokenStorageScope('sandbox', secretKey));
      expect(sandboxScope).not.toContain('tenant_alpha');
      expect(sandboxScope).not.toContain('999');
    });
  });

  describe('MpesaClientPool management', () => {
    it('should register, get, check, list, remove, and clear tenants', () => {
      const pool = new MpesaClientPool();

      expect(() =>
        pool.register('', {
          consumerKey: 'k1',
          consumerSecret: 's1',
          shortcode: '174379',
          passkey: 'p1',
          environment: 'sandbox',
        }),
      ).toThrow(ValidationError);

      const tenantA = pool.register('tenant-a', {
        consumerKey: 'key_a',
        consumerSecret: 'sec_a',
        shortcode: '174379',
        passkey: 'pk_a',
        environment: 'sandbox',
      });

      expect(tenantA).toBeInstanceOf(Mpesa);
      expect(pool.has('tenant-a')).toBe(true);
      expect(pool.get('tenant-a')).toBe(tenantA);
      expect(pool.listTenants()).toEqual(['tenant-a']);

      expect(() => pool.get('missing-tenant')).toThrow(MissingConfigError);

      expect(pool.remove('tenant-a')).toBe(true);
      expect(pool.has('tenant-a')).toBe(false);

      pool.register('tenant-b', {
        consumerKey: 'key_b',
        consumerSecret: 'sec_b',
        shortcode: '600000',
        passkey: 'pk_b',
        environment: 'production',
      });
      pool.clear();
      expect(pool.listTenants()).toEqual([]);
    });

    it('should inherit default logger and hooks while allowing per-tenant overrides', async () => {
      const sharedEvents: string[] = [];
      const overrideEvents: string[] = [];

      const pool = new MpesaClientPool({
        hooks: {
          onTokenRefresh: () => sharedEvents.push('shared-refresh'),
        },
      });

      const clientA = pool.register('tenant-a', {
        consumerKey: 'key_a',
        consumerSecret: 'sec_a',
        shortcode: '174379',
        passkey: 'pk_a',
        environment: 'sandbox',
      });

      const clientB = pool.register('tenant-b', {
        consumerKey: 'key_b',
        consumerSecret: 'sec_b',
        shortcode: '600000',
        passkey: 'pk_b',
        environment: 'sandbox',
        hooks: {
          onTokenRefresh: () => overrideEvents.push('override-refresh'),
        },
      });

      const mockA = new MockAdapter(
        (clientA as unknown as { httpClient: AxiosInstance }).httpClient,
      );
      const mockB = new MockAdapter(
        (clientB as unknown as { httpClient: AxiosInstance }).httpClient,
      );
      mockA.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'tok_a',
        expires_in: '3599',
      });
      mockB.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'tok_b',
        expires_in: '3599',
      });

      await clientA.getAccessToken();
      await clientB.getAccessToken();

      expect(sharedEvents).toEqual(['shared-refresh']);
      expect(overrideEvents).toEqual(['override-refresh']);
    });
  });

  describe('Shared storage tenant isolation', () => {
    it('should isolate tokens across tenants sharing a RedisTokenStorage without leaking consumerKey', async () => {
      const redisData = new Map<string, string>();
      const redisClient = {
        setex: jest.fn(async (key: string, _ttl: number, value: string) => {
          redisData.set(key, value);
          return 'OK';
        }),
        get: jest.fn(async (key: string) => redisData.get(key) ?? null),
        del: jest.fn(async (key: string) => (redisData.delete(key) ? 1 : 0)),
      };

      const sharedRedis = new RedisTokenStorage(redisClient, { keyPrefix: 'daraja:pool' });
      const pool = new MpesaClientPool({ tokenStorage: sharedRedis });

      const clientA = pool.register('tenant-a', {
        consumerKey: 'RAW_KEY_ALPHA_SECRET',
        consumerSecret: 'sec_a',
        shortcode: '174379',
        passkey: 'pk_a',
        environment: 'sandbox',
      });
      const clientB = pool.register('tenant-b', {
        consumerKey: 'RAW_KEY_BETA_SECRET',
        consumerSecret: 'sec_b',
        shortcode: '600000',
        passkey: 'pk_b',
        environment: 'sandbox',
      });

      const mockA = new MockAdapter(
        (clientA as unknown as { httpClient: AxiosInstance }).httpClient,
      );
      const mockB = new MockAdapter(
        (clientB as unknown as { httpClient: AxiosInstance }).httpClient,
      );

      mockA.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'token_for_alpha',
        expires_in: '3599',
      });
      mockB.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'token_for_beta',
        expires_in: '3599',
      });

      expect(await clientA.getAccessToken()).toBe('token_for_alpha');
      expect(await clientB.getAccessToken()).toBe('token_for_beta');

      // Re-reading from shared Redis returns each tenant's own isolated token
      expect(await clientA.getAccessToken()).toBe('token_for_alpha');
      expect(await clientB.getAccessToken()).toBe('token_for_beta');

      const keys = Array.from(redisData.keys());
      expect(keys).toHaveLength(2);
      expect(keys[0]).not.toBe(keys[1]);
      for (const key of keys) {
        expect(key).not.toContain('RAW_KEY_ALPHA_SECRET');
        expect(key).not.toContain('RAW_KEY_BETA_SECRET');
        expect(key).toMatch(/^daraja:pool:sandbox:[0-9a-f]{16}:access_token$/);
      }
    });

    it('should isolate tokens across tenants sharing a MongoDBTokenStorage', async () => {
      const docs = new Map<string, { token: string; expiresAt: Date }>();
      const mongoCollection = {
        updateOne: jest.fn(
          async (filter: Record<string, unknown>, update: Record<string, unknown>) => {
            const set = update.$set as { token: string; expiresAt: Date };
            docs.set(String(filter._id), set);
          },
        ),
        findOne: jest.fn(async (query: Record<string, unknown>) => {
          const doc = docs.get(String(query._id));
          if (doc && doc.expiresAt > new Date()) {
            return { token: doc.token };
          }
          return null;
        }),
        deleteOne: jest.fn(async (filter: Record<string, unknown>) => {
          docs.delete(String(filter._id));
        }),
      };

      const pool = new MpesaClientPool({
        tokenStorage: new MongoDBTokenStorage(mongoCollection),
      });

      const clientA = pool.register('alpha', {
        consumerKey: 'MONGO_RAW_A',
        consumerSecret: 'sec_a',
        shortcode: '174379',
        passkey: 'pk_a',
        environment: 'production',
      });
      const clientB = pool.register('beta', {
        consumerKey: 'MONGO_RAW_B',
        consumerSecret: 'sec_b',
        shortcode: '600000',
        passkey: 'pk_b',
        environment: 'production',
      });

      new MockAdapter((clientA as unknown as { httpClient: AxiosInstance }).httpClient)
        .onGet('/oauth/v1/generate?grant_type=client_credentials')
        .reply(200, { access_token: 'mongo_tok_a', expires_in: '3599' });

      new MockAdapter((clientB as unknown as { httpClient: AxiosInstance }).httpClient)
        .onGet('/oauth/v1/generate?grant_type=client_credentials')
        .reply(200, { access_token: 'mongo_tok_b', expires_in: '3599' });

      expect(await clientA.getAccessToken()).toBe('mongo_tok_a');
      expect(await clientB.getAccessToken()).toBe('mongo_tok_b');

      const docIds = Array.from(docs.keys());
      expect(docIds).toHaveLength(2);
      for (const id of docIds) {
        expect(id).not.toContain('MONGO_RAW_A');
        expect(id).not.toContain('MONGO_RAW_B');
        expect(id).toMatch(/^mpesa_access_token:production:[0-9a-f]{16}$/);
      }
    });

    it('should isolate tokens across tenants sharing MemoryTokenStorage or FileTokenStorage', async () => {
      const sharedMemory = new MemoryTokenStorage();
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daraja-pool-file-'));

      try {
        const poolMem = new MpesaClientPool({ tokenStorage: sharedMemory });
        const m1 = poolMem.register('t1', {
          consumerKey: 'MEM_KEY_1',
          consumerSecret: 's1',
          shortcode: '174379',
          passkey: 'p1',
          environment: 'sandbox',
        });
        const m2 = poolMem.register('t2', {
          consumerKey: 'MEM_KEY_2',
          consumerSecret: 's2',
          shortcode: '600000',
          passkey: 'p2',
          environment: 'sandbox',
        });

        new MockAdapter((m1 as unknown as { httpClient: AxiosInstance }).httpClient)
          .onGet('/oauth/v1/generate?grant_type=client_credentials')
          .reply(200, { access_token: 'mem_tok_1', expires_in: '3599' });
        new MockAdapter((m2 as unknown as { httpClient: AxiosInstance }).httpClient)
          .onGet('/oauth/v1/generate?grant_type=client_credentials')
          .reply(200, { access_token: 'mem_tok_2', expires_in: '3599' });

        expect(await m1.getAccessToken()).toBe('mem_tok_1');
        expect(await m2.getAccessToken()).toBe('mem_tok_2');
        expect(await m1.getAccessToken()).toBe('mem_tok_1');

        const fileStorage = new FileTokenStorage(path.join(tempDir, 'token.json'));
        const scoped1 = fileStorage.withScope(createTokenStorageScope('sandbox', 'RAW_FILE_KEY_1'));
        const scoped2 = fileStorage.withScope(createTokenStorageScope('sandbox', 'RAW_FILE_KEY_2'));

        scoped1.set('file_tok_1', 3600);
        scoped2.set('file_tok_2', 3600);

        expect(scoped1.get()).toBe('file_tok_1');
        expect(scoped2.get()).toBe('file_tok_2');

        const files = fs.readdirSync(tempDir);
        expect(files).toHaveLength(2);
        for (const file of files) {
          expect(file).not.toContain('RAW_FILE_KEY');
          expect(fs.statSync(path.join(tempDir, file)).mode & 0o777).toBe(0o600);
        }
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });
});
