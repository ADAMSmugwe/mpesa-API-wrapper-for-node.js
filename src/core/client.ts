import axios, { AxiosInstance, AxiosError, AxiosRequestConfig } from 'axios';
import { MpesaConfig, MpesaEnvironment } from './types';
import {
  MpesaError,
  MpesaAuthError,
  MpesaNetworkError,
  MpesaResponseError,
  TimeoutError,
  MaxRetriesExceededError,
} from './errors';
import { calculateBackoff, sleep } from './utils';
import { resolveCredentials } from './config';

const BASE_URLS = {
  sandbox: 'https://sandbox.safaricom.co.ke',
  production: 'https://api.safaricom.co.ke',
} as const;

export function getBaseUrl(env: MpesaEnvironment): string {
  return BASE_URLS[env];
}

export function createHttpClient(config: MpesaConfig): AxiosInstance {
  const baseURL = getBaseUrl(resolveCredentials(config).environment ?? 'sandbox');
  const timeout = config.timeout ?? 30000;

  const instance = axios.create({
    baseURL,
    timeout,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  instance.interceptors.request.use(
    (requestConfig) => requestConfig,
    (error) => Promise.reject(error),
  );

  instance.interceptors.response.use(
    (response) => response,
    (error: AxiosError) => Promise.reject(transformAxiosError(error)),
  );

  return instance;
}

function transformAxiosError(error: AxiosError): Error {
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    return new TimeoutError('Request timed out');
  }

  if (!error.response) {
    const details = typeof error.toJSON === 'function' ? error.toJSON() : undefined;
    return new MpesaNetworkError(error.message || 'Network error occurred', details);
  }

  const { status, data } = error.response;
  const responseData = (data ?? {}) as Record<string, unknown>;

  const errorMessage =
    (typeof responseData.errorMessage === 'string' && responseData.errorMessage) ||
    (typeof responseData.ResponseDescription === 'string' && responseData.ResponseDescription) ||
    (typeof responseData.message === 'string' && responseData.message) ||
    error.message ||
    'Unknown error occurred';

  const responseCode =
    (typeof responseData.errorCode === 'string' && responseData.errorCode) ||
    (typeof responseData.ResponseCode === 'string' && responseData.ResponseCode) ||
    String(status);

  return new MpesaResponseError(errorMessage, responseCode, status, responseData);
}

const DEFAULT_RETRY_CONFIG = {
  maxRetries: 3,
  initialDelay: 1000,
  maxDelay: 10000,
  backoffMultiplier: 2,
};

export interface RetryOptions {
  idempotent?: boolean;
}

export async function executeWithRetry<T>(
  requestFn: () => Promise<T>,
  maxRetries: number = DEFAULT_RETRY_CONFIG.maxRetries,
  options: RetryOptions = {},
): Promise<T> {
  const idempotent = options.idempotent ?? true;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await requestFn();
    } catch (error) {
      lastError = error;

      if (error instanceof MpesaAuthError) {
        throw error;
      }

      if (error instanceof TimeoutError || error instanceof MpesaNetworkError) {
        if (!idempotent) {
          throw error;
        }
      } else if (error instanceof MpesaResponseError) {
        if (!shouldRetry(error.statusCode)) {
          throw error;
        }
      } else if (
        error instanceof MpesaError &&
        error.statusCode !== undefined &&
        !shouldRetry(error.statusCode)
      ) {
        throw error;
      }

      if (attempt === maxRetries) {
        throw new MaxRetriesExceededError(maxRetries + 1, lastError);
      }

      const delay = calculateBackoff(
        attempt,
        DEFAULT_RETRY_CONFIG.initialDelay,
        DEFAULT_RETRY_CONFIG.maxDelay,
        DEFAULT_RETRY_CONFIG.backoffMultiplier,
      );

      await sleep(delay);
    }
  }

  throw new MaxRetriesExceededError(maxRetries + 1, lastError);
}

function shouldRetry(statusCode?: number): boolean {
  if (statusCode === undefined) {
    return true;
  }

  if (statusCode >= 500 || statusCode === 429) {
    return true;
  }

  return false;
}

export function addAuthHeader(config: AxiosRequestConfig, token: string): AxiosRequestConfig {
  return {
    ...config,
    headers: {
      ...config.headers,
      Authorization: `Bearer ${token}`,
    },
  };
}

export interface TokenProvider {
  getToken(): Promise<string>;
  clearCache(): Promise<void> | void;
  refreshToken(): Promise<string>;
}

export interface AuthenticatedPostOptions {
  maxRetries?: number;
  idempotent?: boolean;
}

export async function authenticatedPost<T>(
  httpClient: AxiosInstance,
  tokenManager: TokenProvider,
  url: string,
  data: unknown,
  options: AuthenticatedPostOptions = {},
): Promise<T> {
  let token = await tokenManager.getToken();
  let hasRefreshedOn401 = false;
  const maxRetries = options.maxRetries ?? DEFAULT_RETRY_CONFIG.maxRetries;

  return executeWithRetry(
    async () => {
      try {
        const res = await httpClient.post<T>(url, data, addAuthHeader({}, token));
        return res.data;
      } catch (error) {
        if (error instanceof MpesaResponseError && error.statusCode === 401 && !hasRefreshedOn401) {
          hasRefreshedOn401 = true;
          await tokenManager.clearCache();
          token = await tokenManager.refreshToken();
          const retryRes = await httpClient.post<T>(url, data, addAuthHeader({}, token));
          return retryRes.data;
        }
        throw error;
      }
    },
    maxRetries,
    { idempotent: options.idempotent ?? true },
  );
}
