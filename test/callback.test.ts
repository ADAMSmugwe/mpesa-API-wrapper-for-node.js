/**
 * Tests for Callback Middleware and Signature Verification
 */

import * as crypto from 'crypto';
import { Response, NextFunction } from 'express';
import {
  verifyCallbackSignature,
  mpesaCallbackMiddleware,
  c2bCallbackMiddleware,
  MpesaRequest,
} from '../src/middleware/callback';

function createMockRes() {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response & { status: jest.Mock; json: jest.Mock };
}

function signPayload(payload: string | Buffer, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64');
}

describe('Callback Middleware & Signature Verification', () => {
  describe('verifyCallbackSignature', () => {
    const secret = 'my-super-secret';
    const payload = JSON.stringify({ test: 'data' });

    it('should return true for valid signature', () => {
      const sig = signPayload(payload, secret);
      expect(verifyCallbackSignature(payload, sig, secret)).toBe(true);
    });

    it('should return false for mismatched signature length without throwing RangeError', () => {
      expect(() => verifyCallbackSignature(payload, 'short', secret)).not.toThrow();
      expect(verifyCallbackSignature(payload, 'short', secret)).toBe(false);
    });

    it('should return false for empty signature or secret', () => {
      expect(verifyCallbackSignature(payload, '', secret)).toBe(false);
      expect(verifyCallbackSignature(payload, 'abc', '')).toBe(false);
    });
  });

  describe('mpesaCallbackMiddleware', () => {
    const stkPayload = {
      Body: {
        stkCallback: {
          MerchantRequestID: 'mr_1',
          CheckoutRequestID: 'cr_1',
          ResultCode: 0,
          ResultDesc: 'Success',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 100 },
              { Name: 'MpesaReceiptNumber', Value: 'QWE123' },
            ],
          },
        },
      },
    };

    it('should parse valid STK callback and flatten metadata', () => {
      const req = { body: stkPayload, headers: {}, query: {} } as unknown as MpesaRequest;
      const res = createMockRes();
      const next = jest.fn() as NextFunction;

      mpesaCallbackMiddleware()(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(req.mpesa?.ResultCode).toBe(0);
      expect(req.mpesa?.metadata?.Amount).toBe(100);
      expect(req.mpesa?.metadata?.MpesaReceiptNumber).toBe('QWE123');
    });

    it('should prefer req.rawBody over JSON.stringify(req.body) for HMAC verification', () => {
      const rawBody =
        '{\n  "Body": {\n    "stkCallback": {\n      "MerchantRequestID": "mr_1",\n      "CheckoutRequestID": "cr_1",\n      "ResultCode": 0,\n      "ResultDesc": "Success"\n    }\n  }\n}';
      const secret = 'hmac-secret';
      const sig = signPayload(rawBody, secret);

      const req = {
        rawBody,
        body: JSON.parse(rawBody),
        headers: { 'x-mpesa-signature': sig },
        query: {},
      } as unknown as MpesaRequest;
      const res = createMockRes();
      const next = jest.fn() as NextFunction;

      mpesaCallbackMiddleware({ verifySignature: true, secretKey: secret })(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
    });

    it('should return 400 when req.body is undefined', () => {
      const req = { headers: {}, query: {} } as unknown as MpesaRequest;
      const res = createMockRes();
      const next = jest.fn() as NextFunction;

      mpesaCallbackMiddleware()(req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(next).not.toHaveBeenCalled();
    });

    it('should enforce allowedIps and secretToken', () => {
      const middleware = mpesaCallbackMiddleware({
        allowedIps: ['196.201.214.200'],
        secretToken: 'top-secret-token',
      });

      const blockedIpReq = {
        ip: '10.0.0.1',
        body: stkPayload,
        headers: {},
        query: { token: 'top-secret-token' },
      } as unknown as MpesaRequest;
      const res1 = createMockRes();
      middleware(blockedIpReq, res1, jest.fn());
      expect(res1.status).toHaveBeenCalledWith(403);

      const badTokenReq = {
        ip: '::ffff:196.201.214.200',
        body: stkPayload,
        headers: {},
        query: { token: 'wrong' },
      } as unknown as MpesaRequest;
      const res2 = createMockRes();
      middleware(badTokenReq, res2, jest.fn());
      expect(res2.status).toHaveBeenCalledWith(401);

      const okReq = {
        ip: '::ffff:196.201.214.200',
        body: stkPayload,
        headers: { 'x-mpesa-token': 'top-secret-token' },
        query: {},
      } as unknown as MpesaRequest;
      const res3 = createMockRes();
      const next = jest.fn();
      middleware(okReq, res3, next);
      expect(next).toHaveBeenCalledTimes(1);
    });

    it('should not leak raw error.message in HTTP 500 responses', () => {
      const req = {
        get body() {
          throw new Error('SENSITIVE_INTERNAL_STACK_DETAIL');
        },
        headers: {},
        query: {},
      } as unknown as MpesaRequest;
      const res = createMockRes();

      mpesaCallbackMiddleware()(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
      const sentPayload = res.json.mock.calls[0][0];
      expect(sentPayload.ResultDesc).not.toContain('SENSITIVE_INTERNAL_STACK_DETAIL');
    });
  });

  describe('c2bCallbackMiddleware', () => {
    const c2bPayload = {
      TransactionType: 'Pay Bill',
      TransID: 'RKTQDM7W6S',
      TransAmount: '100.00',
      BusinessShortCode: '174379',
      BillRefNumber: 'INV-1',
      MSISDN: '254712345678',
    };

    it('should parse valid C2B callback with signature verification', () => {
      const secret = 'c2b-secret';
      const rawBody = JSON.stringify(c2bPayload);
      const sig = signPayload(rawBody, secret);

      const req = {
        rawBody,
        body: c2bPayload,
        headers: { 'x-mpesa-signature': sig },
        query: {},
      } as unknown as MpesaRequest;
      const res = createMockRes();
      const next = jest.fn();

      c2bCallbackMiddleware({ verifySignature: true, secretKey: secret })(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(req.mpesa?.ResultCode).toBe(0);
      expect(req.mpesa?.metadata?.TransID).toBe('RKTQDM7W6S');
    });

    it('should return 400 when C2B req.body is undefined', () => {
      const req = { headers: {}, query: {} } as unknown as MpesaRequest;
      const res = createMockRes();

      c2bCallbackMiddleware()(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it('should not leak raw error.message in C2B HTTP 500 responses', () => {
      const req = {
        get body() {
          throw new Error('INTERNAL_DB_LEAK');
        },
        headers: {},
        query: {},
      } as unknown as MpesaRequest;
      const res = createMockRes();

      c2bCallbackMiddleware()(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
      const sentPayload = res.json.mock.calls[0][0];
      expect(sentPayload.ResultDesc).not.toContain('INTERNAL_DB_LEAK');
    });
  });
});
