/**
 * Tests for HTTP Client, retry safety, and authenticatedPost
 */

import MockAdapter from 'axios-mock-adapter';
import {
  createHttpClient,
  executeWithRetry,
  authenticatedPost,
  getBaseUrl,
  TokenProvider,
} from '../src/core/client';
import {
  MpesaAuthError,
  MpesaNetworkError,
  MpesaResponseError,
  TimeoutError,
  MaxRetriesExceededError,
} from '../src/core/errors';
import * as utils from '../src/core/utils';
import { MpesaConfig } from '../src/core/types';

describe('HTTP Client & Retry Safety', () => {
  const config: MpesaConfig = {
    cKey: 'test_key',
    cSecret: 'test_secret',
    shortcode: '174379',
    passkey: 'test_passkey',
    env: 'sandbox',
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should resolve sandbox and production base URLs', () => {
    expect(getBaseUrl('sandbox')).toBe('https://sandbox.safaricom.co.ke');
    expect(getBaseUrl('production')).toBe('https://api.safaricom.co.ke');
  });

  describe('executeWithRetry', () => {
    it('should never retry MpesaAuthError', async () => {
      const fn = jest.fn().mockRejectedValue(new MpesaAuthError('Invalid token', 401));

      await expect(executeWithRetry(fn, 3)).rejects.toThrow(MpesaAuthError);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should never retry non-429 4xx MpesaResponseError', async () => {
      for (const status of [400, 401, 403, 404]) {
        const fn = jest
          .fn()
          .mockRejectedValue(new MpesaResponseError('Client error', String(status), status));

        await expect(executeWithRetry(fn, 3)).rejects.toThrow(MpesaResponseError);
        expect(fn).toHaveBeenCalledTimes(1);
      }
    });

    it('should retry 429 and 5xx errors and succeed on later attempt', async () => {
      jest.spyOn(utils, 'sleep').mockResolvedValue(undefined);
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new MpesaResponseError('Rate limited', '429', 429))
        .mockRejectedValueOnce(new MpesaResponseError('Server error', '503', 503))
        .mockResolvedValue('ok');

      const result = await executeWithRetry(fn, 3);
      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(3);
    });

    it('should preserve lastError in MaxRetriesExceededError details and cause', async () => {
      jest.spyOn(utils, 'sleep').mockResolvedValue(undefined);
      const rootError = new MpesaResponseError('Gateway error', '502', 502);
      const fn = jest.fn().mockRejectedValue(rootError);

      try {
        await executeWithRetry(fn, 2);
        fail('Expected MaxRetriesExceededError');
      } catch (err) {
        expect(err).toBeInstanceOf(MaxRetriesExceededError);
        const maxErr = err as MaxRetriesExceededError;
        expect(maxErr.details).toBe(rootError);
        expect(maxErr.cause).toBe(rootError);
      }
      expect(fn).toHaveBeenCalledTimes(3);
    });

    it('should respect maxRetries: 0 with only 1 attempt', async () => {
      const fn = jest.fn().mockRejectedValue(new MpesaResponseError('Server error', '500', 500));

      await expect(executeWithRetry(fn, 0)).rejects.toThrow(MaxRetriesExceededError);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should NOT retry TimeoutError or MpesaNetworkError when idempotent is false', async () => {
      const timeoutFn = jest.fn().mockRejectedValue(new TimeoutError('Timed out'));
      await expect(executeWithRetry(timeoutFn, 3, { idempotent: false })).rejects.toThrow(
        TimeoutError,
      );
      expect(timeoutFn).toHaveBeenCalledTimes(1);

      const networkFn = jest.fn().mockRejectedValue(new MpesaNetworkError('ECONNRESET'));
      await expect(executeWithRetry(networkFn, 3, { idempotent: false })).rejects.toThrow(
        MpesaNetworkError,
      );
      expect(networkFn).toHaveBeenCalledTimes(1);
    });

    it('should retry TimeoutError when idempotent is true', async () => {
      jest.spyOn(utils, 'sleep').mockResolvedValue(undefined);
      const fn = jest
        .fn()
        .mockRejectedValueOnce(new TimeoutError('Timed out'))
        .mockResolvedValue('recovered');

      await expect(executeWithRetry(fn, 2, { idempotent: true })).resolves.toBe('recovered');
      expect(fn).toHaveBeenCalledTimes(2);
    });
  });

  describe('authenticatedPost', () => {
    it('should attach Bearer token and return response data', async () => {
      const httpClient = createHttpClient(config);
      const mock = new MockAdapter(httpClient);
      const tokenProvider: TokenProvider = {
        getToken: jest.fn().mockResolvedValue('token_abc'),
        clearCache: jest.fn(),
        refreshToken: jest.fn(),
      };

      mock.onPost('/mpesa/test').reply((reqConfig) => {
        expect(reqConfig.headers?.Authorization).toBe('Bearer token_abc');
        return [200, { ResponseCode: '0' }];
      });

      const res = await authenticatedPost<{ ResponseCode: string }>(
        httpClient,
        tokenProvider,
        '/mpesa/test',
        { hello: 'world' },
      );

      expect(res.ResponseCode).toBe('0');
      expect(tokenProvider.refreshToken).not.toHaveBeenCalled();
    });

    it('should refresh token once and retry on unexpected 401', async () => {
      const httpClient = createHttpClient(config);
      const mock = new MockAdapter(httpClient);
      const tokenProvider: TokenProvider = {
        getToken: jest.fn().mockResolvedValue('expired_token'),
        clearCache: jest.fn(),
        refreshToken: jest.fn().mockResolvedValue('fresh_token'),
      };

      mock
        .onPost('/mpesa/test')
        .replyOnce(401, { errorMessage: 'Invalid Access Token' })
        .onPost('/mpesa/test')
        .replyOnce((reqConfig) => {
          expect(reqConfig.headers?.Authorization).toBe('Bearer fresh_token');
          return [200, { ResponseCode: '0' }];
        });

      const res = await authenticatedPost<{ ResponseCode: string }>(
        httpClient,
        tokenProvider,
        '/mpesa/test',
        { hello: 'world' },
      );

      expect(res.ResponseCode).toBe('0');
      expect(tokenProvider.clearCache).toHaveBeenCalledTimes(1);
      expect(tokenProvider.refreshToken).toHaveBeenCalledTimes(1);
      expect(mock.history.post.length).toBe(2);
    });

    it('should fail without infinite loop if retry after 401 also returns 401', async () => {
      const httpClient = createHttpClient(config);
      const mock = new MockAdapter(httpClient);
      const tokenProvider: TokenProvider = {
        getToken: jest.fn().mockResolvedValue('expired_token'),
        clearCache: jest.fn(),
        refreshToken: jest.fn().mockResolvedValue('still_bad_token'),
      };

      mock.onPost('/mpesa/test').reply(401, { errorMessage: 'Unauthorized' });

      await expect(authenticatedPost(httpClient, tokenProvider, '/mpesa/test', {})).rejects.toThrow(
        MpesaResponseError,
      );

      expect(tokenProvider.refreshToken).toHaveBeenCalledTimes(1);
      expect(mock.history.post.length).toBe(2);
    });
  });
});
