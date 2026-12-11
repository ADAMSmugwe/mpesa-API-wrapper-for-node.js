/**
 * Tests for B2B Service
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

describe('B2B Service', () => {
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
      resultUrl: 'https://example.com/b2b-result',
      timeoutUrl: 'https://example.com/b2b-timeout',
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

  it('should send BusinessPayBill B2B payment with AccountReference and normalized Requester', async () => {
    mock.onPost('/mpesa/b2b/v1/paymentrequest').reply((req) => {
      const body = JSON.parse(req.data as string);
      expect(body.CommandID).toBe('BusinessPayBill');
      expect(body.PartyA).toBe('600000');
      expect(body.PartyB).toBe('600111');
      expect(body.SenderIdentifierType).toBe('4');
      expect(body.RecieverIdentifierType).toBe('4');
      expect(body.AccountReference).toBe('INV-2026');
      expect(body.Requester).toBe('254712345678');
      expect(body.Amount).toBe(2500);
      return [
        200,
        {
          OriginatorConversationID: 'orig_b2b_1',
          ConversationID: 'conv_b2b_1',
          ResponseCode: '0',
          ResponseDescription: 'Success',
        },
      ];
    });

    const res = await mpesa.b2b({
      amount: 2500,
      partyB: '600111',
      accountReference: 'INV-2026',
      requester: '0712345678',
    });

    expect(res.ConversationID).toBe('conv_b2b_1');
  });

  it('should send BusinessBuyGoods without requiring accountReference', async () => {
    mock.onPost('/mpesa/b2b/v1/paymentrequest').reply((req) => {
      const body = JSON.parse(req.data as string);
      expect(body.CommandID).toBe('BusinessBuyGoods');
      expect(body.PartyB).toBe('7972829');
      expect(body.AccountReference).toBeUndefined();
      return [
        200,
        {
          OriginatorConversationID: 'orig_b2b_2',
          ConversationID: 'conv_b2b_2',
          ResponseCode: '0',
          ResponseDescription: 'Success',
        },
      ];
    });

    const res = await mpesa.b2b({
      amount: 1200,
      partyB: '7972829',
      commandId: 'BusinessBuyGoods',
    });

    expect(res.ResponseCode).toBe('0');
  });

  it('should require accountReference when commandId defaults to BusinessPayBill', async () => {
    await expect(mpesa.b2b({ amount: 1000, partyB: '600111' })).rejects.toThrow(ValidationError);
  });

  it('should validate partyB, amount, requester phone, URLs, and initiator credentials', async () => {
    await expect(mpesa.b2b({ amount: 100, partyB: '12', accountReference: 'REF' })).rejects.toThrow(
      ValidationError,
    );

    await expect(
      mpesa.b2b({ amount: 0.5, partyB: '600111', accountReference: 'REF' }),
    ).rejects.toThrow(InvalidAmountError);

    await expect(
      mpesa.b2b({
        amount: 100,
        partyB: '600111',
        accountReference: 'REF',
        requester: '123',
      }),
    ).rejects.toThrow(InvalidPhoneNumberError);

    const noUrls = new Mpesa({ ...config, resultUrl: undefined, timeoutUrl: undefined });
    await expect(
      noUrls.b2b({ amount: 100, partyB: '600111', accountReference: 'REF' }),
    ).rejects.toThrow(ValidationError);

    await expect(
      mpesa.b2b({
        amount: 100,
        partyB: '600111',
        accountReference: 'REF',
        timeoutUrl: 'http://example.com/to',
      }),
    ).rejects.toThrow(InvalidUrlError);

    const noCred = new Mpesa({ ...config, securityCredential: undefined });
    await expect(
      noCred.b2b({ amount: 100, partyB: '600111', accountReference: 'REF' }),
    ).rejects.toThrow(MissingConfigError);
  });

  it('should NOT auto-retry b2b on ambiguous network timeout', async () => {
    mock.onPost('/mpesa/b2b/v1/paymentrequest').timeout();

    await expect(
      mpesa.b2b({
        amount: 1000,
        partyB: '600111',
        accountReference: 'REF-TIMEOUT',
      }),
    ).rejects.toThrow(TimeoutError);

    expect(mock.history.post.length).toBe(1);
  });
});
