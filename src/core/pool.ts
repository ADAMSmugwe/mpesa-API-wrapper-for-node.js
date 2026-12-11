import { MissingConfigError, ValidationError } from './errors';
import { Mpesa } from './mpesa';
import { TokenStorage } from './token-storage';
import { MpesaConfig, MpesaHooks, MpesaLogger } from './types';

export interface MpesaClientPoolOptions {
  /** Shared token storage backend automatically scoped per tenant (`environment:sha256(consumerKey)`). */
  tokenStorage?: TokenStorage;
  /** Default structured logger inherited by registered tenants unless overridden. */
  logger?: MpesaLogger;
  /** Default telemetry hooks inherited by registered tenants unless overridden. */
  hooks?: MpesaHooks;
}

/**
 * Multi-tenant registry managing isolated `Mpesa` client instances per tenant/merchant.
 */
export class MpesaClientPool {
  private readonly clients = new Map<string, Mpesa>();
  private readonly defaults: MpesaClientPoolOptions;

  constructor(defaults: MpesaClientPoolOptions = {}) {
    this.defaults = defaults;
  }

  public register(tenantId: string, config: MpesaConfig): Mpesa {
    if (!tenantId || typeof tenantId !== 'string' || tenantId.trim() === '') {
      throw new ValidationError('tenantId must be a non-empty string');
    }

    const client = new Mpesa({
      ...this.defaults,
      ...config,
    });
    this.clients.set(tenantId, client);
    return client;
  }

  public get(tenantId: string): Mpesa {
    const client = this.clients.get(tenantId);
    if (!client) {
      throw new MissingConfigError(`tenant "${tenantId}"`);
    }
    return client;
  }

  public has(tenantId: string): boolean {
    return this.clients.has(tenantId);
  }

  public remove(tenantId: string): boolean {
    return this.clients.delete(tenantId);
  }

  public listTenants(): string[] {
    return Array.from(this.clients.keys());
  }

  public clear(): void {
    this.clients.clear();
  }
}
