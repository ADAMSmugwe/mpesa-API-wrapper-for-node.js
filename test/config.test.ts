/**
 * Tests for Mpesa config resolution, backward-compatible aliases, and facade methods
 */

import { AxiosInstance } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import Mpesa, {
  resolveCredentials,
  MissingConfigError,
  InvalidEnvironmentError,
  MpesaConfig,
} from '../src/index';

describe('Mpesa Configuration & Aliases', () => {
  const baseValid = {
    consumerKey: 'canonical_key',
    consumerSecret: 'canonical_secret',
    shortcode: '174379',
    passkey: 'test_passkey',
    environment: 'sandbox' as const,
  };

  describe('resolveCredentials', () => {
    it('should resolve canonical fields and fall back to deprecated aliases', () => {
      expect(resolveCredentials(baseValid)).toEqual({
        consumerKey: 'canonical_key',
        consumerSecret: 'canonical_secret',
        environment: 'sandbox',
      });

      expect(
        resolveCredentials({
          cKey: 'legacy_key',
          cSecret: 'legacy_secret',
          shortcode: '174379',
          passkey: 'pk',
          env: 'production',
        }),
      ).toEqual({
        consumerKey: 'legacy_key',
        consumerSecret: 'legacy_secret',
        environment: 'production',
      });
    });

    it('should prioritize canonical fields over deprecated aliases when both are set', () => {
      expect(
        resolveCredentials({
          ...baseValid,
          cKey: 'legacy_key',
          cSecret: 'legacy_secret',
          env: 'production',
        }),
      ).toEqual({
        consumerKey: 'canonical_key',
        consumerSecret: 'canonical_secret',
        environment: 'sandbox',
      });
    });
  });

  describe('Mpesa constructor validation', () => {
    it('should accept both canonical fields and deprecated aliases', () => {
      expect(() => new Mpesa(baseValid)).not.toThrow();
      expect(
        () =>
          new Mpesa({
            cKey: 'legacy_key',
            cSecret: 'legacy_secret',
            shortcode: '174379',
            passkey: 'pk',
            env: 'sandbox',
          }),
      ).not.toThrow();
    });

    it('should throw MissingConfigError or InvalidEnvironmentError for invalid config', () => {
      expect(() => new Mpesa(null as unknown as MpesaConfig)).toThrow(MissingConfigError);
      expect(() => new Mpesa({ ...baseValid, consumerKey: '' })).toThrow(MissingConfigError);
      expect(() => new Mpesa({ ...baseValid, consumerSecret: '' })).toThrow(MissingConfigError);
      expect(() => new Mpesa({ ...baseValid, shortcode: '' })).toThrow(MissingConfigError);
      expect(() => new Mpesa({ ...baseValid, passkey: '' })).toThrow(MissingConfigError);
      expect(() => new Mpesa({ ...baseValid, environment: undefined })).toThrow(MissingConfigError);
      expect(() => new Mpesa({ ...baseValid, environment: 'staging' as 'sandbox' })).toThrow(
        InvalidEnvironmentError,
      );
      expect(() => new Mpesa({ ...baseValid, shortcode: '123' })).toThrow(MissingConfigError);
    });
  });

  describe('Mpesa token lifecycle facade methods', () => {
    it('should delegate getAccessToken, refreshAccessToken, getTokenExpiry, and clearTokenCache', async () => {
      const mpesa = new Mpesa(baseValid);
      const httpClient = (mpesa as unknown as { httpClient: AxiosInstance }).httpClient;
      const mock = new MockAdapter(httpClient);

      mock
        .onGet('/oauth/v1/generate?grant_type=client_credentials')
        .replyOnce(200, { access_token: 'tok_1', expires_in: '3599' })
        .onGet('/oauth/v1/generate?grant_type=client_credentials')
        .replyOnce(200, { access_token: 'tok_2', expires_in: '3599' });

      expect(mpesa.getTokenExpiry()).toBeNull();
      expect(await mpesa.getAccessToken()).toBe('tok_1');
      expect(mpesa.getTokenExpiry()).toBeGreaterThan(Date.now());

      expect(await mpesa.refreshAccessToken()).toBe('tok_2');

      mpesa.clearTokenCache();
      expect(mpesa.getTokenExpiry()).toBeNull();
    });
  });
});
