import { AxiosInstance } from 'axios';
import { TokenResponse, CachedToken, MpesaConfig } from './types';
import { MpesaAuthError, MpesaResponseError } from './errors';
import { executeWithRetry, safeInvokeHook, safeLog } from './client';
import { createTokenStorageScope, MemoryTokenStorage, TokenStorage } from './token-storage';
import { resolveCredentials } from './config';

export class TokenManager {
  private cachedToken: CachedToken | null = null;
  private refreshPromise: Promise<string> | null = null;
  private hasFetchedToken: boolean = false;
  private readonly httpClient: AxiosInstance;
  private readonly config: MpesaConfig;
  private readonly storage: TokenStorage;

  constructor(httpClient: AxiosInstance, config: MpesaConfig) {
    this.httpClient = httpClient;
    this.config = config;
    const baseStorage = config.tokenStorage ?? new MemoryTokenStorage();
    const { consumerKey, environment } = resolveCredentials(config);

    if (typeof baseStorage.withScope === 'function' && consumerKey && environment) {
      this.storage = baseStorage.withScope(createTokenStorageScope(environment, consumerKey));
    } else {
      this.storage = baseStorage;
    }
  }

  public async getToken(): Promise<string> {
    const storedToken = await this.storage.get();
    if (storedToken) {
      return storedToken;
    }

    if (this.config.autoRefreshToken === false && this.hasFetchedToken) {
      throw new MpesaAuthError('Access token has expired and autoRefreshToken is disabled');
    }

    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = this.refreshToken();

    try {
      const token = await this.refreshPromise;
      return token;
    } finally {
      this.refreshPromise = null;
    }
  }

  public async refreshToken(): Promise<string> {
    try {
      const token = await executeWithRetry(() => this.generateToken(), this.config.maxRetries ?? 3);

      return token;
    } catch (error) {
      await this.clearCache();
      if (error instanceof MpesaAuthError) {
        throw error;
      }
      throw new MpesaAuthError('Failed to generate access token', undefined, error);
    }
  }

  private async generateToken(): Promise<string> {
    const { consumerKey, consumerSecret, environment } = resolveCredentials(this.config);
    const resolvedEnv = environment ?? 'sandbox';
    const credentials = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
    const start = performance.now();

    try {
      const response = await this.httpClient.get<TokenResponse>(
        '/oauth/v1/generate?grant_type=client_credentials',
        {
          headers: {
            Authorization: `Basic ${credentials}`,
          },
        },
      );

      const accessToken = response.data?.access_token;
      const rawExpiresIn = response.data?.expires_in;

      if (!accessToken || typeof accessToken !== 'string') {
        throw new MpesaAuthError('Invalid OAuth response: missing access_token');
      }

      const expiresInSeconds =
        typeof rawExpiresIn === 'number' ? rawExpiresIn : parseInt(String(rawExpiresIn), 10);

      if (!Number.isFinite(expiresInSeconds) || expiresInSeconds <= 0) {
        throw new MpesaAuthError('Invalid OAuth response: invalid expires_in');
      }

      const safeSeconds =
        expiresInSeconds > 60 ? expiresInSeconds - 60 : Math.max(0.1, expiresInSeconds * 0.9);
      const expiresAt = Date.now() + Math.floor(safeSeconds * 1000);

      await this.storage.set(accessToken, expiresInSeconds);

      this.cachedToken = {
        token: accessToken,
        expiresAt,
      };
      this.hasFetchedToken = true;

      const durationMs = Math.round((performance.now() - start) * 100) / 100;
      safeInvokeHook(this.config.hooks?.onTokenRefresh, {
        environment: resolvedEnv,
        expiresInSeconds,
        cached: false,
        durationMs,
      });
      safeLog(this.config.logger, 'debug', 'OAuth access token refreshed', {
        environment: resolvedEnv,
        expiresInSeconds,
        cached: false,
        durationMs,
      });

      return accessToken;
    } catch (error) {
      if (error instanceof MpesaAuthError) {
        throw error;
      }

      if (
        error instanceof MpesaResponseError &&
        error.statusCode !== undefined &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        error.statusCode !== 429
      ) {
        throw new MpesaAuthError(
          error.message || 'Failed to generate OAuth token',
          error.statusCode,
          error,
        );
      }

      throw error;
    }
  }

  public clearCache(): Promise<void> | void {
    this.cachedToken = null;
    this.hasFetchedToken = false;
    return this.storage.clear();
  }

  public getTokenExpiry(): number | null {
    return this.cachedToken ? this.cachedToken.expiresAt : null;
  }

  public hasCachedToken(): boolean {
    return this.cachedToken !== null;
  }

  public getTimeUntilExpiry(): number {
    if (!this.cachedToken) return 0;
    const remaining = this.cachedToken.expiresAt - Date.now();
    return Math.max(0, remaining);
  }
}

export function createTokenManager(httpClient: AxiosInstance, config: MpesaConfig): TokenManager {
  return new TokenManager(httpClient, config);
}
