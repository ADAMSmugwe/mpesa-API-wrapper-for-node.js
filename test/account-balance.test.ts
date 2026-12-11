/**
 * Tests for Account Balance Service
 */

import { AxiosInstance } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { Mpesa } from '../src/index';
import { MpesaConfig } from '../src/core/types';
import { ValidationError, MissingConfigError, InvalidUrlError } from '../src/core/errors';

describe('Account Balance Service', () => {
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
      resultUrl: 'https://example.com/balance-result',
      timeoutUrl: 'https://example.com/balance-timeout',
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

  it('should query account balance with config defaults', async () => {
    mock.onPost('/mpesa/accountbalance/v1/query').reply((req) => {
      const body = JSON.parse(req.data as string);
      expect(body.CommandID).toBe('AccountBalance');
      expect(body.Initiator).toBe('testapi');
      expect(body.SecurityCredential).toBe('encrypted_cred');
      expect(body.PartyA).toBe('600000');
      expect(body.IdentifierType).toBe('4');
      expect(body.ResultURL).toBe('https://example.com/balance-result');
      expect(body.QueueTimeOutURL).toBe('https://example.com/balance-timeout');
      return [
        200,
        {
          OriginatorConversationID: 'orig_bal_1',
          ConversationID: 'conv_bal_1',
          ResponseCode: '0',
          ResponseDescription: 'Accept the service request successfully.',
        },
      ];
    });

    const res = await mpesa.accountBalance();
    expect(res.ResponseCode).toBe('0');
    expect(res.ConversationID).toBe('conv_bal_1');
  });

  it('should support custom partyA, identifierType, remarks, and per-request URLs', async () => {
    mock.onPost('/mpesa/accountbalance/v1/query').reply((req) => {
      const body = JSON.parse(req.data as string);
      expect(body.PartyA).toBe('123456');
      expect(body.IdentifierType).toBe('2');
      expect(body.Remarks).toBe('Till balance check');
      expect(body.ResultURL).toBe('https://override.example.com/res');
      expect(body.QueueTimeOutURL).toBe('https://override.example.com/to');
      return [
        200,
        {
          OriginatorConversationID: 'orig_bal_2',
          ConversationID: 'conv_bal_2',
          ResponseCode: '0',
          ResponseDescription: 'Accepted',
        },
      ];
    });

    const res = await mpesa.accountBalance({
      partyA: '123456',
      identifierType: '2',
      remarks: 'Till balance check',
      resultUrl: 'https://override.example.com/res',
      timeoutUrl: 'https://override.example.com/to',
    });

    expect(res.OriginatorConversationID).toBe('orig_bal_2');
  });

  it('should refresh token and retry on 401', async () => {
    mock
      .onPost('/mpesa/accountbalance/v1/query')
      .replyOnce(401, { errorMessage: 'Invalid Access Token' })
      .onPost('/mpesa/accountbalance/v1/query')
      .replyOnce(200, {
        OriginatorConversationID: 'orig_bal_3',
        ConversationID: 'conv_bal_3',
        ResponseCode: '0',
        ResponseDescription: 'Accepted',
      });

    const res = await mpesa.accountBalance();
    expect(res.ConversationID).toBe('conv_bal_3');
    expect(mock.history.get.length).toBe(2);
  });

  it('should throw ValidationError when resultUrl or timeoutUrl are missing and InvalidUrlError for HTTP', async () => {
    const noUrls = new Mpesa({ ...config, resultUrl: undefined, timeoutUrl: undefined });
    await expect(noUrls.accountBalance()).rejects.toThrow(ValidationError);

    const noTimeout = new Mpesa({ ...config, timeoutUrl: undefined });
    await expect(noTimeout.accountBalance()).rejects.toThrow(ValidationError);

    await expect(mpesa.accountBalance({ resultUrl: 'http://example.com/res' })).rejects.toThrow(
      InvalidUrlError,
    );
  });

  it('should throw MissingConfigError when initiator credentials are missing', async () => {
    const noInit = new Mpesa({ ...config, initiatorName: undefined });
    await expect(noInit.accountBalance()).rejects.toThrow(MissingConfigError);

    const noSec = new Mpesa({ ...config, securityCredential: undefined });
    await expect(noSec.accountBalance()).rejects.toThrow(MissingConfigError);
  });
});
