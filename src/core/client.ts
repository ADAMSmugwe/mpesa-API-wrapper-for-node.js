import axios, { AxiosInstance, AxiosError, AxiosRequestConfig } from 'axios';
import * as crypto from 'crypto';
import { MpesaConfig, MpesaEnvironment, MpesaHooks, MpesaLogger, RequestOptions } from './types';
import {
  MpesaError,
  MpesaAuthError,
  MpesaNetworkError,
  MpesaResponseError,
  TimeoutError,
  MaxRetriesExceededError,
} from './errors';
import { calculateBackoff, sanitizeForLogging, sleep } from './utils';
import { resolveCredentials } from './config';

const BASE_URLS = {
  sandbox: 'https://sandbox.safaricom.co.ke',
  production: 'https://api.safaricom.co.ke',
} as const;

interface TelemetryContext {
  environment: MpesaEnvironment;
  logger?: MpesaLogger;
  hooks?: MpesaHooks;
}

const clientTelemetry = new WeakMap<AxiosInstance, TelemetryContext>();

export function safeInvokeHook<T>(hook: ((event: T) => void) | undefined, event: T): void {
  if (typeof hook !== 'function') {
    return;
  }
  try {
    hook(event);
  } catch {
    // Telemetry hook errors must never abort payment or token flows
  }
}

export function safeLog(
  logger: MpesaLogger | undefined,
  level: keyof MpesaLogger,
  message: string,
  meta?: Record<string, unknown>,
): void {
  const fn = logger?.[level];
  if (typeof fn !== 'function') {
    return;
  }
  try {
    const safeMeta = meta ? sanitizeForLogging(meta) : undefined;
    fn.call(logger, message, safeMeta);
  } catch {
    // Logger errors must never abort payment or token flows
  }
}

export function getBaseUrl(env: MpesaEnvironment): string {
  return BASE_URLS[env];
}

export function createHttpClient(config: MpesaConfig): AxiosInstance {
  const environment = resolveCredentials(config).environment ?? 'sandbox';
  const baseURL = getBaseUrl(environment);
  const timeout = config.timeout ?? 30000;

  const instance = axios.create({
    baseURL,
    timeout,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  clientTelemetry.set(instance, {
    environment,
    logger: config.logger,
    hooks: config.hooks,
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
  onRetry?: (attempt: number, delayMs: number, error: unknown) => void;
}

export async function executeWithRetry<T>(
  requestFn: (attempt: number) => Promise<T>,
  maxRetries: number = DEFAULT_RETRY_CONFIG.maxRetries,
  options: RetryOptions = {},
): Promise<T> {
  const idempotent = options.idempotent ?? true;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await requestFn(attempt);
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

      options.onRetry?.(attempt + 1, delay, error);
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
  requestId?: string;
  timeout?: number;
  environment?: MpesaEnvironment;
  logger?: MpesaLogger;
  hooks?: MpesaHooks;
}

export async function authenticatedPost<T>(
  httpClient: AxiosInstance,
  tokenManager: TokenProvider,
  url: string,
  data: unknown,
  options: AuthenticatedPostOptions = {},
  requestOptions?: RequestOptions,
): Promise<T> {
  const registeredTelemetry = clientTelemetry.get(httpClient);
  const environment = options.environment ?? registeredTelemetry?.environment ?? 'sandbox';
  const logger = options.logger ?? registeredTelemetry?.logger;
  const hooks = options.hooks ?? registeredTelemetry?.hooks;
  const requestId = requestOptions?.requestId ?? options.requestId ?? crypto.randomUUID();
  const timeout = requestOptions?.timeout ?? options.timeout;

  let token = await tokenManager.getToken();
  let hasRefreshedOn401 = false;
  const maxRetries = options.maxRetries ?? DEFAULT_RETRY_CONFIG.maxRetries;

  return executeWithRetry(
    async (attempt) => {
      const attemptStart = performance.now();
      const baseConfig: AxiosRequestConfig = {
        ...(timeout !== undefined ? { timeout } : {}),
        headers: { 'X-Request-ID': requestId },
      };

      safeInvokeHook(hooks?.onRequest, {
        requestId,
        method: 'POST',
        endpoint: url,
        environment,
        attempt,
      });

      safeLog(logger, 'debug', `Daraja POST ${url}`, {
        requestId,
        endpoint: url,
        environment,
        attempt,
        payload: data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined,
      });

      try {
        const res = await httpClient.post<T>(url, data, addAuthHeader(baseConfig, token));
        const durationMs = Math.round((performance.now() - attemptStart) * 100) / 100;
        const statusCode = res.status ?? 200;

        safeInvokeHook(hooks?.onResponse, {
          requestId,
          method: 'POST',
          endpoint: url,
          environment,
          durationMs,
          statusCode,
          attempt,
        });

        safeLog(logger, 'info', `Daraja POST ${url} completed`, {
          requestId,
          endpoint: url,
          environment,
          statusCode,
          durationMs,
          attempt,
        });

        return res.data;
      } catch (error) {
        if (error instanceof MpesaResponseError && error.statusCode === 401 && !hasRefreshedOn401) {
          hasRefreshedOn401 = true;
          await tokenManager.clearCache();
          token = await tokenManager.refreshToken();
          const retryRes = await httpClient.post<T>(url, data, addAuthHeader(baseConfig, token));
          const durationMs = Math.round((performance.now() - attemptStart) * 100) / 100;
          const statusCode = retryRes.status ?? 200;

          safeInvokeHook(hooks?.onResponse, {
            requestId,
            method: 'POST',
            endpoint: url,
            environment,
            durationMs,
            statusCode,
            attempt,
          });

          safeLog(logger, 'info', `Daraja POST ${url} completed after token refresh`, {
            requestId,
            endpoint: url,
            environment,
            statusCode,
            durationMs,
            attempt,
          });

          return retryRes.data;
        }

        const durationMs = Math.round((performance.now() - attemptStart) * 100) / 100;
        const statusCode = error instanceof MpesaError ? error.statusCode : undefined;

        safeInvokeHook(hooks?.onError, {
          requestId,
          method: 'POST',
          endpoint: url,
          environment,
          durationMs,
          statusCode,
          attempt,
          error,
        });

        safeLog(logger, 'error', `Daraja POST ${url} failed`, {
          requestId,
          endpoint: url,
          environment,
          statusCode,
          durationMs,
          attempt,
          errorMessage: error instanceof Error ? error.message : String(error),
        });

        throw error;
      }
    },
    maxRetries,
    {
      idempotent: options.idempotent ?? true,
      onRetry: (retryAttempt, delayMs, error) => {
        safeInvokeHook(hooks?.onRetry, {
          requestId,
          method: 'POST',
          endpoint: url,
          environment,
          attempt: retryAttempt,
          delayMs,
          error,
        });

        safeLog(logger, 'warn', `Retrying Daraja POST ${url}`, {
          requestId,
          endpoint: url,
          environment,
          attempt: retryAttempt,
          delayMs,
        });
      },
    },
  );
}
