/**
 * Tests for B2C Service
 */

import { AxiosInstance } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { Mpesa } from '../src/index';
import { MpesaConfig } from '../src/core/types';
import {
  ValidationError,
  MissingConfigError,
  InvalidAmountError,
  InvalidPhoneNumberError,
  TimeoutError,
} from '../src/core/errors';

describe('B2C Service', () => {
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
      resultUrl: 'https://example.com/result',
      timeoutUrl: 'https://example.com/timeout',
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

  describe('b2c', () => {
    it('should send B2C payment using config default URLs and optional originatorConversationId', async () => {
      mock.onPost('/mpesa/b2c/v1/paymentrequest').reply((req) => {
        const body = JSON.parse(req.data as string);
        expect(body.InitiatorName).toBe('testapi');
        expect(body.SecurityCredential).toBe('test_credential');
        expect(body.Amount).toBe(1000);
        expect(body.PartyB).toBe('254712345678');
        expect(body.ResultURL).toBe('https://example.com/result');
        expect(body.QueueTimeOutURL).toBe('https://example.com/timeout');
        expect(body.OriginatorConversationID).toBe('orig-conv-123');
        return [
          200,
          {
            ConversationID: 'conv_1',
            OriginatorConversationID: 'orig-conv-123',
            ResponseCode: '0',
            ResponseDescription: 'Success',
          },
        ];
      });

      const res = await mpesa.b2c({
        amount: 1000,
        phone: '0712345678',
        originatorConversationId: 'orig-conv-123',
      });

      expect(res.ConversationID).toBe('conv_1');
    });

    it('should fail fast with ValidationError when resultUrl or timeoutUrl are missing', async () => {
      const noUrlsMpesa = new Mpesa({
        ...config,
        resultUrl: undefined,
        timeoutUrl: undefined,
      });

      await expect(
        noUrlsMpesa.b2c({
          amount: 100,
          phone: '0712345678',
        }),
      ).rejects.toThrow(ValidationError);

      await expect(
        noUrlsMpesa.b2c({
          amount: 100,
          phone: '0712345678',
          resultUrl: 'https://example.com/result',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('should require initiator credentials', async () => {
      const badConfig = { ...config };
      delete badConfig.initiatorName;
      delete badConfig.securityCredential;

      const badMpesa = new Mpesa(badConfig);

      await expect(
        badMpesa.b2c({
          amount: 100,
          phone: '0712345678',
          resultUrl: 'https://example.com/result',
          timeoutUrl: 'https://example.com/timeout',
        }),
      ).rejects.toThrow(MissingConfigError);
    });

    it('should reject invalid and fractional amounts with InvalidAmountError', async () => {
      for (const badAmount of [0, -100, 0.01, NaN, Infinity]) {
        await expect(
          mpesa.b2c({
            amount: badAmount,
            phone: '0712345678',
          }),
        ).rejects.toThrow(InvalidAmountError);
      }
      expect(mock.history.post.length).toBe(0);
    });

    it('should throw error for invalid phone', async () => {
      await expect(
        mpesa.b2c({
          amount: 100,
          phone: '123',
        }),
      ).rejects.toThrow(InvalidPhoneNumberError);
    });

    it('should NOT auto-retry b2c on ambiguous network timeout', async () => {
      mock.onPost('/mpesa/b2c/v1/paymentrequest').timeout();

      await expect(
        mpesa.b2c({
          amount: 100,
          phone: '0712345678',
        }),
      ).rejects.toThrow(TimeoutError);

      expect(mock.history.post.length).toBe(1);
    });
  });
});
