/**
 * Tests for Dynamic QR Service
 */

import { AxiosInstance } from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { Mpesa } from '../src/index';
import { MpesaConfig, QrTransactionCode } from '../src/core/types';
import { ValidationError, InvalidAmountError } from '../src/core/errors';

describe('Dynamic QR Service', () => {
  let mpesa: Mpesa;
  let config: MpesaConfig;
  let mock: MockAdapter;

  beforeEach(() => {
    config = {
      consumerKey: 'test_key',
      consumerSecret: 'test_secret',
      shortcode: '174379',
      passkey: 'test_passkey',
      environment: 'sandbox',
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

  it('should generate a Dynamic QR code using config shortcode and default size 300', async () => {
    mock.onPost('/mpesa/qrcode/v1/generate').reply((req) => {
      const body = JSON.parse(req.data as string);
      expect(body).toEqual({
        MerchantName: 'Acme Store',
        RefNo: 'INV-100',
        Amount: 350,
        TrxCode: 'PB',
        CPI: '174379',
        Size: '300',
      });
      return [
        200,
        {
          ResponseCode: '00',
          RequestID: 'qr_req_1',
          ResponseDescription: 'The service request is processed successfully.',
          QRCode: 'iVBORw0KGgoAAAANSUhEUgAA...',
        },
      ];
    });

    const res = await mpesa.generateQr({
      merchantName: 'Acme Store',
      refNo: 'INV-100',
      amount: 350,
      trxCode: 'PB',
    });

    expect(res.ResponseCode).toBe('00');
    expect(res.QRCode).toBe('iVBORw0KGgoAAAANSUhEUgAA...');
  });

  it('should support custom cpi and size', async () => {
    mock.onPost('/mpesa/qrcode/v1/generate').reply((req) => {
      const body = JSON.parse(req.data as string);
      expect(body.CPI).toBe('7972829');
      expect(body.Size).toBe('500');
      expect(body.TrxCode).toBe('BG');
      return [
        200,
        {
          ResponseCode: '00',
          RequestID: 'qr_req_2',
          ResponseDescription: 'Success',
          QRCode: 'base64_qr',
        },
      ];
    });

    const res = await mpesa.generateQr({
      merchantName: 'Till Shop',
      refNo: 'TILL-1',
      amount: 100,
      trxCode: 'BG',
      cpi: '7972829',
      size: '500',
    });

    expect(res.RequestID).toBe('qr_req_2');
  });

  it('should throw ValidationError or InvalidAmountError on invalid inputs', async () => {
    await expect(
      mpesa.generateQr({ merchantName: '', refNo: 'R1', amount: 100, trxCode: 'PB' }),
    ).rejects.toThrow(ValidationError);

    await expect(
      mpesa.generateQr({ merchantName: 'Shop', refNo: '', amount: 100, trxCode: 'PB' }),
    ).rejects.toThrow(ValidationError);

    await expect(
      mpesa.generateQr({
        merchantName: 'Shop',
        refNo: 'R1',
        amount: 100,
        trxCode: 'INVALID' as QrTransactionCode,
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      mpesa.generateQr({
        merchantName: 'Shop',
        refNo: 'R1',
        amount: 0.5,
        trxCode: 'PB',
      }),
    ).rejects.toThrow(InvalidAmountError);

    await expect(
      mpesa.generateQr({
        merchantName: 'Shop',
        refNo: 'R1',
        amount: 100,
        trxCode: 'PB',
        size: '0',
      }),
    ).rejects.toThrow(ValidationError);
  });
});
