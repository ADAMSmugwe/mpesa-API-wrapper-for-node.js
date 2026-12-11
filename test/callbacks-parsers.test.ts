/**
 * Tests for Framework-Agnostic Callback Parsers and Daraja ResultCode Catalog
 */

import * as crypto from 'crypto';
import {
  DARAJA_RESULT_CODES,
  describeResultCode,
  isSuccessResult,
  isUserCancelledResult,
  isRetryableResult,
  parseStkCallback,
  parseC2bCallback,
  parseDarajaResultCallback,
  parseB2cResult,
  parseB2bResult,
  parseReversalResult,
  parseAccountBalanceResult,
  parseTransactionStatusResult,
  parseQueueTimeoutCallback,
  verifyCallbackRequest,
  ValidationError,
} from '../src/index';

describe('Daraja ResultCode Catalog', () => {
  it('should describe known and unknown ResultCodes', () => {
    expect(DARAJA_RESULT_CODES['0']).toBe('Success');
    expect(describeResultCode(0)).toBe('Success');
    expect(describeResultCode('1032')).toBe('Request Cancelled by User');
    expect(describeResultCode(2001)).toBe('Invalid Initiator Information / Wrong PIN');
    expect(describeResultCode('424242')).toBe('Unknown Daraja ResultCode (424242)');
  });

  it('should classify success, user-cancelled, and retryable codes', () => {
    expect(isSuccessResult(0)).toBe(true);
    expect(isSuccessResult('0')).toBe(true);
    expect(isSuccessResult(1032)).toBe(false);

    expect(isUserCancelledResult(1032)).toBe(true);
    expect(isUserCancelledResult('1032')).toBe(true);
    expect(isUserCancelledResult(0)).toBe(false);

    expect(isRetryableResult(17)).toBe(true);
    expect(isRetryableResult('1037')).toBe(true);
    expect(isRetryableResult(1001)).toBe(true);
    expect(isRetryableResult(0)).toBe(false);
    expect(isRetryableResult(1032)).toBe(false);
    expect(isRetryableResult(2001)).toBe(false);
  });
});

describe('Framework-Agnostic Callback Parsers', () => {
  describe('parseStkCallback', () => {
    it('should parse a successful STK callback and flatten metadata', () => {
      const payload = {
        Body: {
          stkCallback: {
            MerchantRequestID: 'mr_123',
            CheckoutRequestID: 'cr_456',
            ResultCode: 0,
            ResultDesc: 'The service request is processed successfully.',
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: 250 },
                { Name: 'MpesaReceiptNumber', Value: 'QWE98765' },
                { Name: 'TransactionDate', Value: 20261211103000 },
                { Name: 'PhoneNumber', Value: '254712345678' },
              ],
            },
          },
        },
      };

      const parsed = parseStkCallback(payload);

      expect(parsed.merchantRequestId).toBe('mr_123');
      expect(parsed.checkoutRequestId).toBe('cr_456');
      expect(parsed.resultCode).toBe(0);
      expect(parsed.isSuccess).toBe(true);
      expect(parsed.isUserCancelled).toBe(false);
      expect(parsed.amount).toBe(250);
      expect(parsed.mpesaReceiptNumber).toBe('QWE98765');
      expect(parsed.transactionDate).toBe(20261211103000);
      expect(parsed.phoneNumber).toBe('254712345678');
      expect(parsed.metadata.Amount).toBe(250);
    });

    it('should parse a user-cancelled STK callback without metadata', () => {
      const payload = {
        Body: {
          stkCallback: {
            MerchantRequestID: 'mr_2',
            CheckoutRequestID: 'cr_2',
            ResultCode: 1032,
            ResultDesc: 'Request cancelled by user',
          },
        },
      };

      const parsed = parseStkCallback(payload);
      expect(parsed.isSuccess).toBe(false);
      expect(parsed.isUserCancelled).toBe(true);
      expect(parsed.amount).toBeUndefined();
      expect(parsed.metadata).toEqual({});
    });

    it('should throw ValidationError on malformed STK payloads instead of TypeError', () => {
      expect(() => parseStkCallback(null)).toThrow(ValidationError);
      expect(() => parseStkCallback([])).toThrow(ValidationError);
      expect(() => parseStkCallback({})).toThrow(ValidationError);
      expect(() => parseStkCallback({ Body: {} })).toThrow(ValidationError);
      expect(() =>
        parseStkCallback({ Body: { stkCallback: { ResultDesc: 'missing code' } } }),
      ).toThrow(ValidationError);
    });
  });

  describe('parseC2bCallback', () => {
    it('should parse C2B confirmation payload with optional fields', () => {
      const payload = {
        TransactionType: 'Pay Bill',
        TransID: 'RKTQDM7W6S',
        TransTime: '20261211103000',
        TransAmount: '1500.00',
        BusinessShortCode: '600999',
        BillRefNumber: 'INV-99',
        InvoiceNumber: 'INV-99',
        OrgAccountBalance: '50000.00',
        ThirdPartyTransID: 'tp_1',
        MSISDN: '254712345678',
        FirstName: 'Jane',
        MiddleName: 'W',
        LastName: 'Doe',
      };

      const parsed = parseC2bCallback(payload);
      expect(parsed.transId).toBe('RKTQDM7W6S');
      expect(parsed.transAmount).toBe('1500.00');
      expect(parsed.billRefNumber).toBe('INV-99');
      expect(parsed.firstName).toBe('Jane');
      expect(parsed.msisdn).toBe('254712345678');
    });

    it('should throw ValidationError on malformed C2B payloads', () => {
      expect(() => parseC2bCallback(null)).toThrow(ValidationError);
      expect(() => parseC2bCallback('invalid')).toThrow(ValidationError);
      expect(() => parseC2bCallback({})).toThrow(ValidationError);
    });
  });

  describe('parseDarajaResultCallback and semantic aliases', () => {
    it('should flatten ResultParameters arrays and expose semantic aliases', () => {
      const payload = {
        Result: {
          ResultType: 0,
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          OriginatorConversationID: 'orig_1',
          ConversationID: 'conv_1',
          TransactionID: 'TX_999',
          ResultParameters: {
            ResultParameter: [
              { Key: 'TransactionAmount', Value: 1000 },
              { Key: 'B2CUtilityAccountAvailableFunds', Value: 45000.5 },
            ],
          },
        },
      };

      const parsed = parseDarajaResultCallback(payload);
      expect(parsed.isSuccess).toBe(true);
      expect(parsed.transactionId).toBe('TX_999');
      expect(parsed.parameters.TransactionAmount).toBe(1000);
      expect(parsed.parameters.B2CUtilityAccountAvailableFunds).toBe(45000.5);

      expect(parseB2cResult(payload)).toEqual(parsed);
      expect(parseB2bResult(payload)).toEqual(parsed);
      expect(parseReversalResult(payload)).toEqual(parsed);
      expect(parseAccountBalanceResult(payload)).toEqual(parsed);
      expect(parseTransactionStatusResult(payload)).toEqual(parsed);
    });

    it('should handle single-object ResultParameter and missing parameters', () => {
      const payload = {
        Result: {
          ResultType: 0,
          ResultCode: '2001',
          ResultDesc: 'Wrong PIN',
          OriginatorConversationID: 'orig_2',
          ConversationID: 'conv_2',
          ResultParameters: {
            ResultParameter: { Key: 'BOCompletedTime', Value: '20261211103500' },
          },
        },
      };

      const parsed = parseDarajaResultCallback(payload);
      expect(parsed.isSuccess).toBe(false);
      expect(parsed.resultCode).toBe(2001);
      expect(parsed.parameters.BOCompletedTime).toBe('20261211103500');
    });

    it('should throw ValidationError on malformed Result payloads', () => {
      expect(() => parseDarajaResultCallback(undefined)).toThrow(ValidationError);
      expect(() => parseDarajaResultCallback({})).toThrow(ValidationError);
      expect(() => parseDarajaResultCallback({ Result: {} })).toThrow(ValidationError);
    });
  });

  describe('parseQueueTimeoutCallback', () => {
    it('should parse Result-wrapped and flat timeout payloads', () => {
      const wrapped = parseQueueTimeoutCallback({
        Result: {
          OriginatorConversationID: 'orig_to_1',
          ConversationID: 'conv_to_1',
          ResultCode: 1037,
          ResultDesc: 'Timeout',
        },
      });
      expect(wrapped.originatorConversationId).toBe('orig_to_1');
      expect(wrapped.resultCode).toBe(1037);

      const flat = parseQueueTimeoutCallback({
        OriginatorConversationID: 'orig_to_2',
        ConversationID: 'conv_to_2',
      });
      expect(flat.originatorConversationId).toBe('orig_to_2');
      expect(flat.resultCode).toBeUndefined();

      expect(() => parseQueueTimeoutCallback(null)).toThrow(ValidationError);
      expect(() => parseQueueTimeoutCallback([])).toThrow(ValidationError);
    });
  });

  describe('verifyCallbackRequest', () => {
    it('should verify allowedIps (with IPv6-mapped IPv4 normalization) and secretToken', () => {
      const options = {
        allowedIps: ['196.201.214.200'],
        secretToken: 'my-secret-token',
      };

      expect(
        verifyCallbackRequest(
          { ip: '10.0.0.1', query: { token: 'my-secret-token' }, body: {} },
          options,
        ),
      ).toEqual({
        valid: false,
        statusCode: 403,
        reason: 'Forbidden: IP address not allowed',
      });

      expect(
        verifyCallbackRequest(
          { ip: '::ffff:196.201.214.200', query: { token: 'wrong' }, body: {} },
          options,
        ),
      ).toEqual({
        valid: false,
        statusCode: 401,
        reason: 'Unauthorized: Invalid or missing secret token',
      });

      expect(
        verifyCallbackRequest(
          {
            ip: '::ffff:196.201.214.200',
            headers: { 'X-Mpesa-Token': 'my-secret-token' },
            body: { ok: true },
          },
          options,
        ),
      ).toEqual({ valid: true });
    });

    it('should reject missing/non-object body and support deprecated verifySignature with rawBody', () => {
      expect(verifyCallbackRequest({ body: undefined })).toEqual({
        valid: false,
        statusCode: 400,
        reason: 'Invalid request: Missing or malformed callback body',
      });

      const rawBody = '{"Body":{"stkCallback":{"ResultCode":0}}}';
      const secret = 'proxy-secret';
      const sig = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');

      expect(
        verifyCallbackRequest(
          {
            rawBody,
            body: JSON.parse(rawBody),
            headers: { 'x-mpesa-signature': sig },
          },
          { verifySignature: true, secretKey: secret },
        ),
      ).toEqual({ valid: true });
    });
  });
});
