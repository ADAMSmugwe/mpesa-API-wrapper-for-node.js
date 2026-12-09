/**
 * Tests for C2B Service
 */

import { AxiosInstance } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { Mpesa } from '../src/index';
import { MpesaConfig } from '../src/core/types';
import { ValidationError, InvalidAmountError, InvalidPhoneNumberError } from '../src/core/errors';

describe('C2B Service', () => {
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

  describe('c2bRegister', () => {
    it('should default to /mpesa/c2b/v2/registerurl', async () => {
      mock.onPost('/mpesa/c2b/v2/registerurl').reply((req) => {
        const body = JSON.parse(req.data as string);
        expect(body.ShortCode).toBe('174379');
        expect(body.ResponseType).toBe('Completed');
        return [
          200,
          {
            OriginatorCoversationID: 'orig_1',
            ResponseCode: '0',
            ResponseDescription: 'Success',
          },
        ];
      });

      const res = await mpesa.c2bRegister({
        validationUrl: 'https://example.com/validate',
        confirmationUrl: 'https://example.com/confirm',
      });

      expect(res.ResponseCode).toBe('0');
    });

    it('should allow opting into v1 endpoint when apiVersion is v1', async () => {
      mock.onPost('/mpesa/c2b/v1/registerurl').reply(200, {
        OriginatorCoversationID: 'orig_v1',
        ResponseCode: '0',
        ResponseDescription: 'Success',
      });

      const res = await mpesa.c2bRegister({
        validationUrl: 'https://example.com/validate',
        confirmationUrl: 'https://example.com/confirm',
        apiVersion: 'v1',
      });

      expect(res.OriginatorCoversationID).toBe('orig_v1');
    });

    it('should validate required URLs', async () => {
      await expect(
        mpesa.c2bRegister({
          validationUrl: '',
          confirmationUrl: 'https://example.com/confirm',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('should validate HTTPS URLs', async () => {
      await expect(
        mpesa.c2bRegister({
          validationUrl: 'http://example.com/validate',
          confirmationUrl: 'https://example.com/confirm',
        }),
      ).rejects.toThrow();
    });
  });

  describe('c2bSimulate', () => {
    it('should simulate C2B payment successfully', async () => {
      mock.onPost('/mpesa/c2b/v1/simulate').reply((req) => {
        const body = JSON.parse(req.data as string);
        expect(body.Amount).toBe(500);
        expect(body.Msisdn).toBe('254712345678');
        expect(body.BillRefNumber).toBe('INV-99');
        return [
          200,
          {
            OriginatorCoversationID: 'sim_1',
            ResponseCode: '0',
            ResponseDescription: 'Accept the service request successfully.',
          },
        ];
      });

      const res = await mpesa.c2bSimulate({
        amount: 500,
        phone: '0712345678',
        billRefNumber: 'INV-99',
      });

      expect(res.OriginatorCoversationID).toBe('sim_1');
    });

    it('should reject invalid and fractional amounts with InvalidAmountError', async () => {
      for (const badAmount of [0, -10, 0.01, NaN]) {
        await expect(
          mpesa.c2bSimulate({
            amount: badAmount,
            phone: '0712345678',
          }),
        ).rejects.toThrow(InvalidAmountError);
      }
      expect(mock.history.post.length).toBe(0);
    });

    it('should throw error for invalid phone', async () => {
      await expect(
        mpesa.c2bSimulate({
          amount: 100,
          phone: '123',
        }),
      ).rejects.toThrow(InvalidPhoneNumberError);
    });
  });
});
