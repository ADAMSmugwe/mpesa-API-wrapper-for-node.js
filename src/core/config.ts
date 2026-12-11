import { MpesaConfig, ResolvedMpesaCredentials } from './types';

/**
 * Resolves the canonical credential/environment fields, falling back to the
 * deprecated v2.0.0 aliases (`cKey`, `cSecret`, `env`). Canonical fields win.
 */
export function resolveCredentials(config: MpesaConfig): ResolvedMpesaCredentials {
  return {
    consumerKey: config.consumerKey ?? config.cKey,
    consumerSecret: config.consumerSecret ?? config.cSecret,
    environment: config.environment ?? config.env,
  };
}
