/**
 * Tests for Token Storage adapters
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  MemoryTokenStorage,
  FileTokenStorage,
  RedisTokenStorage,
  MongoDBTokenStorage,
} from '../src/core/token-storage';

describe('Token Storage Adapters', () => {
  describe('MemoryTokenStorage', () => {
    it('should store, retrieve, and clear tokens', () => {
      const storage = new MemoryTokenStorage();
      expect(storage.get()).toBeNull();
      expect(storage.isValid()).toBe(false);

      storage.set('mem_token', 3600);
      expect(storage.get()).toBe('mem_token');
      expect(storage.isValid()).toBe(true);
      expect(storage.getExpiry()).toBeGreaterThan(Date.now());

      storage.clear();
      expect(storage.get()).toBeNull();
      expect(storage.getExpiry()).toBeNull();
    });

    it('should clamp short TTLs without immediately expiring', () => {
      const storage = new MemoryTokenStorage();
      storage.set('short_token', 10);
      expect(storage.isValid()).toBe(true);
      expect(storage.get()).toBe('short_token');
    });
  });

  describe('FileTokenStorage', () => {
    let tempDir: string;
    let tokenFile: string;

    beforeEach(() => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mpesa-token-test-'));
      tokenFile = path.join(tempDir, '.mpesa-token.json');
    });

    afterEach(() => {
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('should persist token with 0600 permissions, retrieve, and clear it', () => {
      const storage = new FileTokenStorage(tokenFile);
      expect(storage.get()).toBeNull();

      storage.set('file_token', 3600);
      expect(storage.get()).toBe('file_token');
      expect(storage.isValid()).toBe(true);

      const stat = fs.statSync(tokenFile);
      expect(stat.mode & 0o777).toBe(0o600);

      storage.clear();
      expect(storage.get()).toBeNull();
      expect(fs.existsSync(tokenFile)).toBe(false);
    });

    it('should return null for corrupted JSON file', () => {
      fs.writeFileSync(tokenFile, '{not-json', 'utf-8');
      const storage = new FileTokenStorage(tokenFile);
      expect(storage.get()).toBeNull();
    });
  });

  describe('RedisTokenStorage', () => {
    it('should support ioredis setex and clamp short TTLs', async () => {
      const mockClient = {
        setex: jest.fn().mockResolvedValue('OK'),
        get: jest.fn().mockResolvedValue('redis_token'),
        del: jest.fn().mockResolvedValue(1),
      };

      const storage = new RedisTokenStorage(mockClient, { keyPrefix: 'custom' });
      await storage.set('redis_token', 30);
      expect(mockClient.setex).toHaveBeenCalledWith('custom:access_token', 1, 'redis_token');

      await storage.set('redis_token_2', 3600);
      expect(mockClient.setex).toHaveBeenCalledWith('custom:access_token', 3540, 'redis_token_2');

      expect(await storage.get()).toBe('redis_token');
      expect(await storage.isValid()).toBe(true);

      await storage.clear();
      expect(mockClient.del).toHaveBeenCalledWith('custom:access_token');
    });

    it('should support node-redis v4 setEx', async () => {
      const mockClient = {
        setEx: jest.fn().mockResolvedValue('OK'),
        get: jest.fn().mockResolvedValue(null),
        del: jest.fn().mockResolvedValue(0),
      };

      const storage = new RedisTokenStorage(mockClient);
      await storage.set('v4_token', 120);

      expect(mockClient.setEx).toHaveBeenCalledWith('mpesa:token:access_token', 60, 'v4_token');
      expect(await storage.isValid()).toBe(false);
    });
  });

  describe('MongoDBTokenStorage', () => {
    it('should store, query, and delete token in Mongo collection', async () => {
      const collection = {
        updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
        findOne: jest.fn().mockResolvedValue({ token: 'mongo_token' }),
        deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
      };

      const storage = new MongoDBTokenStorage(collection);
      await storage.set('mongo_token', 3600);
      expect(collection.updateOne).toHaveBeenCalledTimes(1);

      expect(await storage.get()).toBe('mongo_token');
      expect(await storage.isValid()).toBe(true);

      await storage.clear();
      expect(collection.deleteOne).toHaveBeenCalledWith({ _id: 'mpesa_access_token' });
    });
  });
});
