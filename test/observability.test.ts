/**
 * Tests for Observability, Telemetry Hooks, Correlation IDs, and Structured Logging
 */

import { AxiosInstance } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import Mpesa, { MpesaHooks, MpesaLogger, MpesaConfig } from '../src/index';
import * as utils from '../src/core/utils';

describe('Observability & Telemetry Hooks', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function createInstrumentedClient(overrides: Partial<MpesaConfig> = {}) {
    const events: string[] = [];
    const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];

    const logger: MpesaLogger = {
      debug: (message, meta) => logs.push({ level: 'debug', message, meta }),
      info: (message, meta) => logs.push({ level: 'info', message, meta }),
      warn: (message, meta) => logs.push({ level: 'warn', message, meta }),
      error: (message, meta) => logs.push({ level: 'error', message, meta }),
    };

    const hooks: MpesaHooks = {
      onTokenRefresh: (event) => {
        events.push(`token:${event.environment}:${event.expiresInSeconds}`);
      },
      onRequest: (event) => {
        events.push(`request:${event.requestId}:${event.endpoint}:${event.attempt}`);
      },
      onResponse: (event) => {
        events.push(`response:${event.requestId}:${event.statusCode}:${event.attempt}`);
      },
      onError: (event) => {
        events.push(`error:${event.requestId}:${event.statusCode ?? 'none'}:${event.attempt}`);
      },
      onRetry: (event) => {
        events.push(`retry:${event.requestId}:${event.attempt}:${event.delayMs}`);
      },
    };

    const mpesa = new Mpesa({
      consumerKey: 'super_secret_consumer_key',
      consumerSecret: 'super_secret_consumer_secret',
      shortcode: '174379',
      passkey: 'super_secret_passkey',
      environment: 'sandbox',
      callbackUrl: 'https://example.com/callback',
      initiatorName: 'inituser',
      securityCredential: 'super_secret_encrypted_cred',
      logger,
      hooks,
      ...overrides,
    });

    const httpClient = (mpesa as unknown as { httpClient: AxiosInstance }).httpClient;
    const mock = new MockAdapter(httpClient);
    mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
      access_token: 'super_secret_oauth_token',
      expires_in: '3599',
    });

    return { mpesa, mock, events, logs };
  }

  it('should emit hooks in order with custom requestId correlation and durationMs', async () => {
    const responseEvents: Array<{ requestId: string; durationMs: number; statusCode: number }> = [];
    const { mpesa, mock, events } = createInstrumentedClient({
      hooks: {
        onTokenRefresh: (e) => events.push(`token:${e.cached}:${e.expiresInSeconds}`),
        onRequest: (e) => events.push(`request:${e.requestId}:${e.endpoint}:${e.attempt}`),
        onResponse: (e) => {
          events.push(`response:${e.requestId}:${e.statusCode}:${e.attempt}`);
          responseEvents.push({
            requestId: e.requestId,
            durationMs: e.durationMs,
            statusCode: e.statusCode,
          });
        },
      },
    });

    mock.onPost('/mpesa/stkpush/v1/processrequest').reply((req) => {
      expect(req.headers?.['X-Request-ID']).toBe('corr-order-123');
      return [
        200,
        {
          MerchantRequestID: 'mr_1',
          CheckoutRequestID: 'cr_1',
          ResponseCode: '0',
          ResponseDescription: 'Success',
          CustomerMessage: 'Success',
        },
      ];
    });

    await mpesa.stkPush(
      {
        amount: 100,
        phone: '0712345678',
        accountReference: 'INV-123',
      },
      { requestId: 'corr-order-123' },
    );

    expect(events).toEqual([
      'token:false:3599',
      'request:corr-order-123:/mpesa/stkpush/v1/processrequest:0',
      'response:corr-order-123:200:0',
    ]);
    expect(responseEvents[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(responseEvents[0].statusCode).toBe(200);
  });

  it('should auto-generate UUID requestId and emit onError/onRetry/onResponse across retries', async () => {
    jest.spyOn(utils, 'sleep').mockResolvedValue(undefined);
    const { mpesa, mock, events } = createInstrumentedClient();

    mock
      .onPost('/mpesa/stkpushquery/v1/query')
      .replyOnce(503, { errorMessage: 'Service Unavailable' })
      .onPost('/mpesa/stkpushquery/v1/query')
      .replyOnce(200, {
        ResponseCode: '0',
        ResponseDescription: 'Accepted',
        MerchantRequestID: 'mr_1',
        CheckoutRequestID: 'cr_1',
        ResultCode: '0',
        ResultDesc: 'Success',
      });

    await mpesa.stkQuery({ checkoutRequestId: 'cr_1' });

    expect(events[0]).toBe('token:sandbox:3599');
    expect(events[1]).toMatch(/^request:[0-9a-f-]{36}:\/mpesa\/stkpushquery\/v1\/query:0$/);
    expect(events[2]).toMatch(/^error:[0-9a-f-]{36}:503:0$/);
    expect(events[3]).toMatch(/^retry:[0-9a-f-]{36}:1:1000$/);
    expect(events[4]).toMatch(/^request:[0-9a-f-]{36}:\/mpesa\/stkpushquery\/v1\/query:1$/);
    expect(events[5]).toMatch(/^response:[0-9a-f-]{36}:200:1$/);
  });

  it('should never log raw secrets, tokens, passwords, or SecurityCredentials', async () => {
    const { mpesa, mock, logs } = createInstrumentedClient();

    mock.onPost('/mpesa/b2c/v1/paymentrequest').reply(200, {
      ConversationID: 'conv_1',
      OriginatorConversationID: 'orig_1',
      ResponseCode: '0',
      ResponseDescription: 'Success',
    });

    await mpesa.b2c({
      amount: 500,
      phone: '0712345678',
      resultUrl: 'https://example.com/res',
      timeoutUrl: 'https://example.com/to',
    });

    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain('super_secret_consumer_key');
    expect(serialized).not.toContain('super_secret_consumer_secret');
    expect(serialized).not.toContain('super_secret_passkey');
    expect(serialized).not.toContain('super_secret_oauth_token');
    expect(serialized).not.toContain('super_secret_encrypted_cred');
    expect(serialized).toContain('***REDACTED***');
  });

  it('should never crash payment calls when user hooks or logger throw', async () => {
    jest.spyOn(utils, 'sleep').mockResolvedValue(undefined);

    const throwingLogger: MpesaLogger = {
      debug: () => {
        throw new Error('logger debug failed');
      },
      info: () => {
        throw new Error('logger info failed');
      },
      warn: () => {
        throw new Error('logger warn failed');
      },
      error: () => {
        throw new Error('logger error failed');
      },
    };

    const throwingHooks: MpesaHooks = {
      onTokenRefresh: () => {
        throw new Error('onTokenRefresh failed');
      },
      onRequest: () => {
        throw new Error('onRequest failed');
      },
      onResponse: () => {
        throw new Error('onResponse failed');
      },
      onError: () => {
        throw new Error('onError failed');
      },
      onRetry: () => {
        throw new Error('onRetry failed');
      },
    };

    const { mpesa, mock } = createInstrumentedClient({
      logger: throwingLogger,
      hooks: throwingHooks,
    });

    mock
      .onPost('/mpesa/stkpushquery/v1/query')
      .replyOnce(503, { errorMessage: 'Temporary' })
      .onPost('/mpesa/stkpushquery/v1/query')
      .replyOnce(200, {
        ResponseCode: '0',
        ResponseDescription: 'Accepted',
        MerchantRequestID: 'mr_1',
        CheckoutRequestID: 'cr_1',
        ResultCode: '0',
        ResultDesc: 'Success',
      });

    const res = await mpesa.stkQuery({ checkoutRequestId: 'cr_1' });
    expect(res.ResultCode).toBe('0');
  });
});
