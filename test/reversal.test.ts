/**
 * Tests for Transaction Reversal Service
 */

import { AxiosInstance } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { Mpesa } from '../src/index';
import { MpesaConfig } from '../src/core/types';
import {
  ValidationError,
  MissingConfigError,
  InvalidAmountError,
  InvalidUrlError,
  TimeoutError,
} from '../src/core/errors';

describe('Reversal Service', () => {
  let mpesa: Mpesa;
  let config: MpesaConfig;
  let mock: MockAdapter;

  beforeEach(() => {
    config = {
      consumerKey: 'test_key',
      consumerSecret: 'test_secret',
      shortcode: '600000',
      passkey: 'test_passkey',
      environment: 'sandbox',
      initiatorName: 'testapi',
      securityCredential: 'encrypted_cred',
      resultUrl: 'https://example.com/reversal-result',
      timeoutUrl: 'https://example.com/reversal-timeout',
    };

    mpesa = new Mpesa(config);
    const httpClient = (mpesa as unknown as { httpClient: AxiosInstance }).httpClient;
    mock = new MockAdapter(httpClient);
    mock.onGet('/oauth/v1/generate?grant_type=client_credentials').reply(200, {
      access_token: 'mock_token',
      expires_in: '3599',
    });
  });

  afterEach(() => {
    mock.reset();
  });

  it('should reverse transaction with RecieverIdentifierType 11 default', async () => {
    mock.onPost('/mpesa/reversal/v1/request').reply((req) => {
      const body = JSON.parse(req.data as string);
      expect(body.CommandID).toBe('TransactionReversal');
      expect(body.TransactionID).toBe('OEI2AK4Q16');
      expect(body.Amount).toBe(500);
      expect(body.ReceiverParty).toBe('600000');
      expect(body.RecieverIdentifierType).toBe('11');
      expect(body.ResultURL).toBe('https://example.com/reversal-result');
      expect(body.QueueTimeOutURL).toBe('https://example.com/reversal-timeout');
      return [
        200,
        {
          OriginatorConversationID: 'orig_rev_1',
          ConversationID: 'conv_rev_1',
          ResponseCode: '0',
          ResponseDescription: 'Accept the service request successfully.',
        },
      ];
    });

    const res = await mpesa.reverseTransaction({
      transactionId: 'OEI2AK4Q16',
      amount: 500,
    });

    expect(res.ResponseCode).toBe('0');
    expect(res.ConversationID).toBe('conv_rev_1');
  });

  it('should reject invalid and fractional amounts with InvalidAmountError', async () => {
    for (const badAmount of [0, -100, 0.01, 12.5, NaN, Infinity]) {
      await expect(
        mpesa.reverseTransaction({ transactionId: 'OEI2AK4Q16', amount: badAmount }),
      ).rejects.toThrow(InvalidAmountError);
    }
    expect(mock.history.post.length).toBe(0);
  });

  it('should fail fast on missing transactionId, URLs, invalid URLs, and missing credentials', async () => {
    await expect(mpesa.reverseTransaction({ transactionId: '', amount: 100 })).rejects.toThrow(
      ValidationError,
    );

    const noUrls = new Mpesa({ ...config, resultUrl: undefined, timeoutUrl: undefined });
    await expect(noUrls.reverseTransaction({ transactionId: 'TX1', amount: 100 })).rejects.toThrow(
      ValidationError,
    );

    await expect(
      mpesa.reverseTransaction({
        transactionId: 'TX1',
        amount: 100,
        resultUrl: 'http://example.com/res',
      }),
    ).rejects.toThrow(InvalidUrlError);

    const noCred = new Mpesa({ ...config, initiatorName: undefined });
    await expect(noCred.reverseTransaction({ transactionId: 'TX1', amount: 100 })).rejects.toThrow(
      MissingConfigError,
    );
  });

  it('should NOT auto-retry reversal on ambiguous network timeout', async () => {
    mock.onPost('/mpesa/reversal/v1/request').timeout();

    await expect(
      mpesa.reverseTransaction({
        transactionId: 'OEI2AK4Q16',
        amount: 500,
      }),
    ).rejects.toThrow(TimeoutError);

    expect(mock.history.post.length).toBe(1);
  });
});
