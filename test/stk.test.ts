/**
 * Tests for STK Push Service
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
  InvalidUrlError,
  TimeoutError,
} from '../src/core/errors';

describe('STK Push Service', () => {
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
      callbackUrl: 'https://example.com/callback',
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

  describe('stkPush', () => {
    it('should initiate PayBill STK Push by default using config callbackUrl', async () => {
      mock.onPost('/mpesa/stkpush/v1/processrequest').reply((req) => {
        const body = JSON.parse(req.data as string);
        expect(body.TransactionType).toBe('CustomerPayBillOnline');
        expect(body.BusinessShortCode).toBe('174379');
        expect(body.PartyB).toBe('174379');
        expect(body.PartyA).toBe('254712345678');
        expect(body.Amount).toBe(100);
        expect(body.CallBackURL).toBe('https://example.com/callback');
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

      const res = await mpesa.stkPush({
        amount: 100,
        phone: '0712345678',
        accountReference: 'INV-001',
      });

      expect(res.CheckoutRequestID).toBe('cr_1');
      expect(res.ResponseCode).toBe('0');
    });

    it('should support BuyGoods Till Numbers via transactionType and partyB', async () => {
      mock.onPost('/mpesa/stkpush/v1/processrequest').reply((req) => {
        const body = JSON.parse(req.data as string);
        expect(body.TransactionType).toBe('CustomerBuyGoodsOnline');
        expect(body.BusinessShortCode).toBe('174379');
        expect(body.PartyB).toBe('123456');
        return [
          200,
          {
            MerchantRequestID: 'mr_2',
            CheckoutRequestID: 'cr_2',
            ResponseCode: '0',
            ResponseDescription: 'Success',
            CustomerMessage: 'Success',
          },
        ];
      });

      const res = await mpesa.stkPush({
        amount: 250,
        phone: '0112345678',
        accountReference: 'TILL-001',
        transactionType: 'CustomerBuyGoodsOnline',
        partyB: '123456',
      });

      expect(res.CheckoutRequestID).toBe('cr_2');
    });

    it('should infer CustomerBuyGoodsOnline when legacy tillNumber is provided', async () => {
      mock.onPost('/mpesa/stkpush/v1/processrequest').reply((req) => {
        const body = JSON.parse(req.data as string);
        expect(body.TransactionType).toBe('CustomerBuyGoodsOnline');
        expect(body.PartyB).toBe('555666');
        return [
          200,
          {
            MerchantRequestID: 'mr_3',
            CheckoutRequestID: 'cr_3',
            ResponseCode: '0',
            ResponseDescription: 'Success',
            CustomerMessage: 'Success',
          },
        ];
      });

      await mpesa.stkPush({
        amount: 50,
        phone: '0712345678',
        accountReference: 'LEGACY-TILL',
        tillNumber: '555666',
      });
    });

    it('should throw ValidationError when callbackUrl is missing from both config and request', async () => {
      const noCallbackMpesa = new Mpesa({
        ...config,
        callbackUrl: undefined,
      });

      await expect(
        noCallbackMpesa.stkPush({
          amount: 100,
          phone: '0712345678',
          accountReference: 'Test',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('should throw InvalidUrlError for non-HTTPS callbackUrl', async () => {
      await expect(
        mpesa.stkPush({
          amount: 100,
          phone: '0712345678',
          accountReference: 'Test',
          callbackUrl: 'http://example.com/callback',
        }),
      ).rejects.toThrow(InvalidUrlError);
    });

    it('should throw InvalidAmountError for 0, negative, NaN, Infinity, or decimal amounts', async () => {
      for (const badAmount of [0, -50, 0.01, 10.5, NaN, Infinity]) {
        await expect(
          mpesa.stkPush({
            amount: badAmount,
            phone: '0712345678',
            accountReference: 'Test',
          }),
        ).rejects.toThrow(InvalidAmountError);
      }
      expect(mock.history.post.length).toBe(0);
    });

    it('should throw error for missing shortcode', () => {
      const badConfig = { ...config, shortcode: '' };
      expect(() => new Mpesa(badConfig)).toThrow(MissingConfigError);
    });

    it('should throw InvalidPhoneNumberError for invalid phone number', async () => {
      await expect(
        mpesa.stkPush({
          amount: 100,
          phone: '123',
          accountReference: 'Test',
        }),
      ).rejects.toThrow(InvalidPhoneNumberError);
    });

    it('should NOT auto-retry stkPush on ambiguous network timeout', async () => {
      mock.onPost('/mpesa/stkpush/v1/processrequest').timeout();

      await expect(
        mpesa.stkPush({
          amount: 100,
          phone: '0712345678',
          accountReference: 'TIMEOUT-1',
        }),
      ).rejects.toThrow(TimeoutError);

      expect(mock.history.post.length).toBe(1);
    });
  });

  describe('stkQuery', () => {
    it('should validate checkoutRequestId', async () => {
      await expect(
        mpesa.stkQuery({
          checkoutRequestId: '',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('should query STK Push status', async () => {
      mock.onPost('/mpesa/stkpushquery/v1/query').reply(200, {
        ResponseCode: '0',
        ResponseDescription: 'Accepted',
        MerchantRequestID: 'mr_1',
        CheckoutRequestID: 'cr_1',
        ResultCode: '0',
        ResultDesc: 'Processed successfully',
      });

      const res = await mpesa.stkQuery({ checkoutRequestId: 'cr_1' });
      expect(res.ResultCode).toBe('0');
      expect(res.CheckoutRequestID).toBe('cr_1');
    });
  });
});
