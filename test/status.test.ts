/**
 * Tests for Transaction Status Service
 */

import { AxiosInstance } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { Mpesa } from '../src/index';
import { MpesaConfig } from '../src/core/types';
import { ValidationError, MissingConfigError, InvalidUrlError } from '../src/core/errors';

describe('Transaction Status Service', () => {
  let mpesa: Mpesa;
  let config: MpesaConfig;
  let mock: MockAdapter;

  beforeEach(() => {
    config = {
      cKey: 'test_key',
      cSecret: 'test_secret',
      shortcode: '174379',
      passkey: 'test_passkey',
      env: 'sandbox',
      initiatorName: 'testapi',
      securityCredential: 'test_credential',
      resultUrl: 'https://example.com/status-result',
      timeoutUrl: 'https://example.com/status-timeout',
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

  it('should query transaction status using config default URLs', async () => {
    mock.onPost('/mpesa/transactionstatus/v1/query').reply((req) => {
      const body = JSON.parse(req.data as string);
      expect(body.TransactionID).toBe('OEI2AK4Q16');
      expect(body.ResultURL).toBe('https://example.com/status-result');
      expect(body.QueueTimeOutURL).toBe('https://example.com/status-timeout');
      return [
        200,
        {
          OriginatorConversationID: 'orig_1',
          ConversationID: 'conv_1',
          ResponseCode: '0',
          ResponseDescription: 'Success',
        },
      ];
    });

    const res = await mpesa.transactionStatus({ transactionId: 'OEI2AK4Q16' });
    expect(res.ResponseCode).toBe('0');
    expect(res.ConversationID).toBe('conv_1');
  });

  it('should refresh token and retry on unexpected 401', async () => {
    mock
      .onPost('/mpesa/transactionstatus/v1/query')
      .replyOnce(401, { errorMessage: 'Invalid Access Token' })
      .onPost('/mpesa/transactionstatus/v1/query')
      .replyOnce(200, {
        OriginatorConversationID: 'orig_2',
        ConversationID: 'conv_2',
        ResponseCode: '0',
        ResponseDescription: 'Success',
      });

    const res = await mpesa.transactionStatus({ transactionId: 'OEI2AK4Q16' });
    expect(res.ConversationID).toBe('conv_2');
    expect(mock.history.get.length).toBe(2);
  });

  it('should throw ValidationError when transactionId or URLs are missing', async () => {
    await expect(mpesa.transactionStatus({ transactionId: '' })).rejects.toThrow(ValidationError);

    const noUrlMpesa = new Mpesa({ ...config, resultUrl: undefined, timeoutUrl: undefined });
    await expect(noUrlMpesa.transactionStatus({ transactionId: 'TX123' })).rejects.toThrow(
      ValidationError,
    );
  });

  it('should throw InvalidUrlError for non-HTTPS URLs', async () => {
    await expect(
      mpesa.transactionStatus({
        transactionId: 'TX123',
        resultUrl: 'http://example.com/result',
      }),
    ).rejects.toThrow(InvalidUrlError);
  });

  it('should throw MissingConfigError when initiator credentials are missing', async () => {
    const noCredMpesa = new Mpesa({
      ...config,
      initiatorName: undefined,
      securityCredential: undefined,
    });

    await expect(noCredMpesa.transactionStatus({ transactionId: 'TX123' })).rejects.toThrow(
      MissingConfigError,
    );
  });
});
