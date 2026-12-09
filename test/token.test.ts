/**
 * Tests for Token Manager
 */

import MockAdapter from 'axios-mock-adapter';
import { TokenManager } from '../src/core/token';
import { createHttpClient } from '../src/core/client';
import { MpesaConfig } from '../src/core/types';
import { MpesaAuthError } from '../src/core/errors';
import { TokenStorage } from '../src/core/token-storage';
import * as utils from '../src/core/utils';

describe('TokenManager', () => {
  let mock: MockAdapter;
  let config: MpesaConfig;
  let tokenManager: TokenManager;

  beforeEach(() => {
    config = {
      cKey: 'test_key',
      cSecret: 'test_secret',
      shortcode: '174379',
      passkey: 'test_passkey',
      env: 'sandbox',
    };

    const httpClient = createHttpClient(config);
    mock = new MockAdapter(httpClient);
    tokenManager = new TokenManager(httpClient, config);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    mock.reset();
    tokenManager.clearCache();
  });

  describe('getToken', () => {
    it('should generate token on first call', async () => {
      mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'test_token_123',
        expires_in: '3599',
      });

      const token = await tokenManager.getToken();

      expect(token).toBe('test_token_123');
      expect(mock.history.get.length).toBe(1);
    });

    it('should return cached token if still valid', async () => {
      mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'test_token_123',
        expires_in: '3599',
      });

      const token1 = await tokenManager.getToken();
      const token2 = await tokenManager.getToken();

      expect(token1).toBe(token2);
      expect(mock.history.get.length).toBe(1);
    });

    it('should refresh token if expired and clamp short TTLs', async () => {
      mock
        .onGet('/oauth/v1/generate?grant_type=client_credentials')
        .replyOnce(200, {
          access_token: 'token_1',
          expires_in: '1',
        })
        .onGet('/oauth/v1/generate?grant_type=client_credentials')
        .replyOnce(200, {
          access_token: 'token_2',
          expires_in: '3599',
        });

      const token1 = await tokenManager.getToken();
      expect(token1).toBe('token_1');
      expect(tokenManager.getTokenExpiry()!).toBeGreaterThan(Date.now());

      await new Promise((resolve) => setTimeout(resolve, 1000));

      const token2 = await tokenManager.getToken();
      expect(token2).toBe('token_2');
      expect(mock.history.get.length).toBe(2);
    });

    it('should handle concurrent token requests', async () => {
      mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'test_token',
        expires_in: '3599',
      });

      const [token1, token2, token3] = await Promise.all([
        tokenManager.getToken(),
        tokenManager.getToken(),
        tokenManager.getToken(),
      ]);

      expect(token1).toBe('test_token');
      expect(token2).toBe('test_token');
      expect(token3).toBe('test_token');
      expect(mock.history.get.length).toBe(1);
    });

    it('should use custom tokenStorage when provided', async () => {
      let stored: string | null = null;
      const customStorage: TokenStorage = {
        set: jest.fn(async (token: string) => {
          stored = token;
        }),
        get: jest.fn(async () => stored),
        clear: jest.fn(async () => {
          stored = null;
        }),
        isValid: jest.fn(async () => stored !== null),
      };

      const httpClient = createHttpClient({ ...config, tokenStorage: customStorage });
      const customMock = new MockAdapter(httpClient);
      customMock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'custom_stored_token',
        expires_in: 3600,
      });

      const customTm = new TokenManager(httpClient, { ...config, tokenStorage: customStorage });

      const first = await customTm.getToken();
      const second = await customTm.getToken();

      expect(first).toBe('custom_stored_token');
      expect(second).toBe('custom_stored_token');
      expect(customStorage.set).toHaveBeenCalledWith('custom_stored_token', 3600);
      expect(customMock.history.get.length).toBe(1);
    });

    it('should throw MpesaAuthError when autoRefreshToken is false and token expired', async () => {
      const httpClient = createHttpClient({ ...config, autoRefreshToken: false });
      const noRefreshMock = new MockAdapter(httpClient);
      noRefreshMock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'short_token',
        expires_in: '1',
      });

      const noRefreshTm = new TokenManager(httpClient, { ...config, autoRefreshToken: false });
      await expect(noRefreshTm.getToken()).resolves.toBe('short_token');

      await new Promise((resolve) => setTimeout(resolve, 1000));

      await expect(noRefreshTm.getToken()).rejects.toThrow(MpesaAuthError);
    });
  });

  describe('refreshToken', () => {
    it('should force refresh even if cached token is valid', async () => {
      mock
        .onGet('/oauth/v1/generate?grant_type=client_credentials')
        .replyOnce(200, {
          access_token: 'token_1',
          expires_in: '3599',
        })
        .onGet('/oauth/v1/generate?grant_type=client_credentials')
        .replyOnce(200, {
          access_token: 'token_2',
          expires_in: '3599',
        });

      await tokenManager.getToken();
      const newToken = await tokenManager.refreshToken();

      expect(newToken).toBe('token_2');
      expect(mock.history.get.length).toBe(2);
    });

    it('should throw MpesaAuthError immediately on 401 authentication failure without retrying', async () => {
      const sleepSpy = jest.spyOn(utils, 'sleep');
      mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(401, {
        errorMessage: 'Invalid credentials',
      });

      await expect(tokenManager.refreshToken()).rejects.toThrow(MpesaAuthError);

      expect(sleepSpy).not.toHaveBeenCalled();
      expect(mock.history.get.length).toBe(1);
    });

    it('should throw MpesaAuthError when access_token is missing', async () => {
      mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        expires_in: '3599',
      });

      await expect(tokenManager.refreshToken()).rejects.toThrow(MpesaAuthError);
      expect(mock.history.get.length).toBe(1);
    });

    it('should throw MpesaAuthError when expires_in is NaN or invalid', async () => {
      mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'token',
        expires_in: 'invalid',
      });

      await expect(tokenManager.refreshToken()).rejects.toThrow(MpesaAuthError);
      expect(mock.history.get.length).toBe(1);
    });

    it('should respect maxRetries: 0 on transient server failure', async () => {
      const httpClient = createHttpClient({ ...config, maxRetries: 0 });
      const zeroRetryMock = new MockAdapter(httpClient);
      zeroRetryMock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(500, {
        errorMessage: 'Server error',
      });

      const zeroRetryTm = new TokenManager(httpClient, { ...config, maxRetries: 0 });

      await expect(zeroRetryTm.refreshToken()).rejects.toThrow(MpesaAuthError);
      expect(zeroRetryMock.history.get.length).toBe(1);
    });
  });

  describe('clearCache', () => {
    it('should clear cached token', async () => {
      mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'test_token',
        expires_in: '3599',
      });

      await tokenManager.getToken();
      expect(tokenManager.hasCachedToken()).toBe(true);

      tokenManager.clearCache();
      expect(tokenManager.hasCachedToken()).toBe(false);
    });
  });

  describe('getTokenExpiry', () => {
    it('should return null when no token is cached', () => {
      expect(tokenManager.getTokenExpiry()).toBeNull();
    });

    it('should return expiry timestamp when token is cached', async () => {
      mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'test_token',
        expires_in: '3599',
      });

      await tokenManager.getToken();
      const expiry = tokenManager.getTokenExpiry();

      expect(expiry).not.toBeNull();
      expect(typeof expiry).toBe('number');
      expect(expiry! > Date.now()).toBe(true);
    });
  });

  describe('getTimeUntilExpiry', () => {
    it('should return 0 when no token is cached', () => {
      expect(tokenManager.getTimeUntilExpiry()).toBe(0);
    });

    it('should return time remaining until expiry', async () => {
      mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
        access_token: 'test_token',
        expires_in: '3599',
      });

      await tokenManager.getToken();
      const timeRemaining = tokenManager.getTimeUntilExpiry();

      expect(timeRemaining).toBeGreaterThan(0);
      expect(timeRemaining).toBeLessThanOrEqual(3599000);
    });
  });
});
