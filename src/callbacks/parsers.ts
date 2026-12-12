import * as crypto from 'crypto';
import { ValidationError } from '../core/errors';
import { isSuccessResult, isUserCancelledResult } from '../core/result-codes';

/**
 * Security options for verifying incoming Daraja callbacks (framework-agnostic).
 *
 * Safaricom Daraja does **not** sign callbacks. The protections that actually work are:
 * 1. `secretToken` – embed a long random token in the callback URL you register
 *    (e.g. `https://api.example.com/mpesa/callback?token=<secret>`) and reject requests without it.
 * 2. `allowedIps` – only accept callbacks from Safaricom's published callback IP ranges
 *    (make sure caller IP resolution trusts reverse proxies as needed).
 * 3. Before fulfilling an order, confirm the payment server-side with
 *    `mpesa.stkQuery()` / `mpesa.transactionStatus()` instead of trusting the callback body alone.
 */
export interface CallbackSecurityOptions {
  /**
   * @deprecated Safaricom Daraja does not send HMAC signature headers, so enabling this
   * rejects every genuine Daraja callback. Only use it behind your own signing proxy that
   * adds an HMAC-SHA256 (base64) header. Prefer `secretToken` + `allowedIps` + `stkQuery`/`transactionStatus`.
   */
  verifySignature?: boolean;
  /** @deprecated Only used by the deprecated `verifySignature` option. */
  secretKey?: string;
  /** @deprecated Only used by the deprecated `verifySignature` option. */
  signatureHeader?: string;
  /** Allow-list of caller IPs (e.g. Safaricom's published callback IPs). */
  allowedIps?: string[];
  /** Shared secret expected in the callback URL query (`tokenQueryParam`) or `tokenHeader`. */
  secretToken?: string;
  /** Query parameter carrying the secret token. Defaults to `token`. */
  tokenQueryParam?: string;
  /** Header carrying the secret token. Defaults to `x-mpesa-token`. */
  tokenHeader?: string;
}

export interface CallbackVerificationInput {
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  ip?: string;
  rawBody?: string | Buffer;
  body?: unknown;
}

export interface CallbackVerificationResult {
  valid: boolean;
  statusCode?: number;
  reason?: string;
}

export interface ParsedStkCallback {
  merchantRequestId: string;
  checkoutRequestId: string;
  resultCode: number;
  resultDesc: string;
  isSuccess: boolean;
  isUserCancelled: boolean;
  amount?: number;
  mpesaReceiptNumber?: string;
  transactionDate?: string | number;
  phoneNumber?: string;
  metadata: Record<string, string | number>;
  raw: Record<string, unknown>;
}

export interface ParsedC2bCallback {
  transactionType: string;
  transId: string;
  transTime?: string;
  transAmount?: string | number;
  businessShortCode?: string;
  billRefNumber?: string;
  invoiceNumber?: string;
  orgAccountBalance?: string | number;
  thirdPartyTransId?: string;
  msisdn?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  raw: Record<string, unknown>;
}

export interface ParsedDarajaResultCallback {
  resultType: number;
  resultCode: number;
  resultDesc: string;
  isSuccess: boolean;
  originatorConversationId: string;
  conversationId: string;
  transactionId?: string;
  parameters: Record<string, string | number | boolean | null>;
  raw: Record<string, unknown>;
}

export interface ParsedQueueTimeoutCallback {
  originatorConversationId?: string;
  conversationId?: string;
  resultCode?: number;
  resultDesc?: string;
  raw: Record<string, unknown>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeIp(ip?: string): string {
  if (!ip) {
    return '';
  }
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

function getHeaderCaseInsensitive(
  headers: Record<string, string | string[] | undefined> | undefined,
  headerName: string,
): string {
  if (!headers) {
    return '';
  }
  const target = headerName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return typeof value === 'string' ? value : Array.isArray(value) ? (value[0] ?? '') : '';
    }
  }
  return '';
}

function parseNumericCode(value: unknown, fieldName: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  throw new ValidationError(`Invalid or missing ${fieldName}`);
}

function asOptionalString(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return String(value);
}

function asOptionalNumberOrString(value: unknown): string | number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value !== '') {
    return value;
  }
  return undefined;
}

/**
 * @deprecated Safaricom Daraja does not sign callbacks, so there is no genuine signature to verify.
 * Kept for backward compatibility and for setups with a custom signing proxy in front of the app.
 */
export function verifyCallbackSignature(
  payload: string | Buffer,
  signature: string,
  secretKey: string,
): boolean {
  if (!signature || !secretKey) {
    return false;
  }

  const computedSignature = crypto.createHmac('sha256', secretKey).update(payload).digest('base64');

  return timingSafeStringEqual(signature, computedSignature);
}

export function verifyCallbackRequest(
  input: CallbackVerificationInput,
  options: CallbackSecurityOptions = {},
): CallbackVerificationResult {
  const {
    verifySignature = false,
    secretKey = '',
    signatureHeader = 'x-mpesa-signature',
    allowedIps,
    secretToken,
    tokenQueryParam = 'token',
    tokenHeader = 'x-mpesa-token',
  } = options;

  if (allowedIps && allowedIps.length > 0) {
    const clientIp = normalizeIp(input.ip);
    const normalizedAllowed = allowedIps.map((ip) => normalizeIp(ip));
    if (!clientIp || !normalizedAllowed.includes(clientIp)) {
      return {
        valid: false,
        statusCode: 403,
        reason: 'Forbidden: IP address not allowed',
      };
    }
  }

  if (secretToken) {
    const queryValue = input.query?.[tokenQueryParam];
    const headerValue = getHeaderCaseInsensitive(input.headers, tokenHeader);
    const providedToken = typeof queryValue === 'string' ? queryValue : headerValue;

    if (!providedToken || !timingSafeStringEqual(providedToken, secretToken)) {
      return {
        valid: false,
        statusCode: 401,
        reason: 'Unauthorized: Invalid or missing secret token',
      };
    }
  }

  if (!isPlainObject(input.body)) {
    return {
      valid: false,
      statusCode: 400,
      reason: 'Invalid request: Missing or malformed callback body',
    };
  }

  if (verifySignature) {
    if (!secretKey) {
      return {
        valid: false,
        statusCode: 500,
        reason: 'Server configuration error: Secret key not provided',
      };
    }

    const signature = getHeaderCaseInsensitive(input.headers, signatureHeader);
    if (!signature) {
      return {
        valid: false,
        statusCode: 401,
        reason: 'Missing signature header',
      };
    }

    const payload = input.rawBody !== undefined ? input.rawBody : JSON.stringify(input.body);
    if (!verifyCallbackSignature(payload, signature, secretKey)) {
      return {
        valid: false,
        statusCode: 401,
        reason: 'Invalid signature',
      };
    }
  }

  return { valid: true };
}

export function parseStkCallback(payload: unknown): ParsedStkCallback {
  if (!isPlainObject(payload)) {
    throw new ValidationError('Invalid STK callback payload: expected an object');
  }

  const body = payload.Body;
  if (!isPlainObject(body)) {
    throw new ValidationError('Invalid STK callback payload: missing Body');
  }

  const stkCallback = body.stkCallback;
  if (!isPlainObject(stkCallback)) {
    throw new ValidationError('Invalid STK callback payload: missing stkCallback');
  }

  const merchantRequestId = asOptionalString(stkCallback.MerchantRequestID) ?? '';
  const checkoutRequestId = asOptionalString(stkCallback.CheckoutRequestID) ?? '';
  const resultCode = parseNumericCode(stkCallback.ResultCode, 'stkCallback.ResultCode');
  const resultDesc = asOptionalString(stkCallback.ResultDesc) ?? '';

  const metadata: Record<string, string | number> = {};
  const callbackMetadata = stkCallback.CallbackMetadata;
  if (isPlainObject(callbackMetadata) && Array.isArray(callbackMetadata.Item)) {
    for (const item of callbackMetadata.Item) {
      if (isPlainObject(item) && typeof item.Name === 'string' && item.Value !== undefined) {
        if (typeof item.Value === 'string' || typeof item.Value === 'number') {
          metadata[item.Name] = item.Value;
        }
      }
    }
  }

  const rawAmount = metadata.Amount;
  const amount =
    typeof rawAmount === 'number'
      ? rawAmount
      : typeof rawAmount === 'string' && rawAmount !== '' && Number.isFinite(Number(rawAmount))
        ? Number(rawAmount)
        : undefined;

  return {
    merchantRequestId,
    checkoutRequestId,
    resultCode,
    resultDesc,
    isSuccess: isSuccessResult(resultCode),
    isUserCancelled: isUserCancelledResult(resultCode),
    amount,
    mpesaReceiptNumber: asOptionalString(metadata.MpesaReceiptNumber),
    transactionDate: metadata.TransactionDate,
    phoneNumber: asOptionalString(metadata.PhoneNumber),
    metadata,
    raw: payload,
  };
}

export function parseC2bCallback(payload: unknown): ParsedC2bCallback {
  if (!isPlainObject(payload)) {
    throw new ValidationError('Invalid C2B callback payload: expected an object');
  }

  const hasAnyC2bField =
    payload.TransID !== undefined ||
    payload.TransactionType !== undefined ||
    payload.MSISDN !== undefined ||
    payload.TransAmount !== undefined;

  if (!hasAnyC2bField) {
    throw new ValidationError('Invalid C2B callback payload: missing transaction fields');
  }

  return {
    transactionType: asOptionalString(payload.TransactionType) ?? '',
    transId: asOptionalString(payload.TransID) ?? '',
    transTime: asOptionalString(payload.TransTime),
    transAmount: asOptionalNumberOrString(payload.TransAmount),
    businessShortCode: asOptionalString(payload.BusinessShortCode),
    billRefNumber: asOptionalString(payload.BillRefNumber),
    invoiceNumber: asOptionalString(payload.InvoiceNumber),
    orgAccountBalance: asOptionalNumberOrString(payload.OrgAccountBalance),
    thirdPartyTransId: asOptionalString(payload.ThirdPartyTransID),
    msisdn: asOptionalString(payload.MSISDN),
    firstName: asOptionalString(payload.FirstName),
    middleName: asOptionalString(payload.MiddleName),
    lastName: asOptionalString(payload.LastName),
    raw: payload,
  };
}

export function parseDarajaResultCallback(payload: unknown): ParsedDarajaResultCallback {
  if (!isPlainObject(payload)) {
    throw new ValidationError('Invalid Daraja Result callback payload: expected an object');
  }

  const result = payload.Result;
  if (!isPlainObject(result)) {
    throw new ValidationError('Invalid Daraja Result callback payload: missing Result');
  }

  const resultType =
    result.ResultType !== undefined ? parseNumericCode(result.ResultType, 'Result.ResultType') : 0;
  const resultCode = parseNumericCode(result.ResultCode, 'Result.ResultCode');
  const resultDesc = asOptionalString(result.ResultDesc) ?? '';
  const originatorConversationId = asOptionalString(result.OriginatorConversationID) ?? '';
  const conversationId = asOptionalString(result.ConversationID) ?? '';
  const transactionId = asOptionalString(result.TransactionID);

  const parameters: Record<string, string | number | boolean | null> = {};
  const resultParams = result.ResultParameters;
  if (isPlainObject(resultParams) && resultParams.ResultParameter !== undefined) {
    const paramList = Array.isArray(resultParams.ResultParameter)
      ? resultParams.ResultParameter
      : [resultParams.ResultParameter];

    for (const entry of paramList) {
      if (isPlainObject(entry) && typeof entry.Key === 'string') {
        const val = entry.Value;
        if (
          val === null ||
          typeof val === 'string' ||
          typeof val === 'number' ||
          typeof val === 'boolean'
        ) {
          parameters[entry.Key] = val;
        } else if (val !== undefined) {
          parameters[entry.Key] = JSON.stringify(val);
        }
      }
    }
  }

  return {
    resultType,
    resultCode,
    resultDesc,
    isSuccess: isSuccessResult(resultCode),
    originatorConversationId,
    conversationId,
    transactionId,
    parameters,
    raw: payload,
  };
}

export const parseB2cResult = parseDarajaResultCallback;
export const parseB2bResult = parseDarajaResultCallback;
export const parseReversalResult = parseDarajaResultCallback;
export const parseAccountBalanceResult = parseDarajaResultCallback;
export const parseTransactionStatusResult = parseDarajaResultCallback;

export function parseQueueTimeoutCallback(payload: unknown): ParsedQueueTimeoutCallback {
  if (!isPlainObject(payload)) {
    throw new ValidationError('Invalid queue timeout callback payload: expected an object');
  }

  const source = isPlainObject(payload.Result) ? payload.Result : payload;
  const resultCodeRaw = source.ResultCode;
  const resultCode =
    resultCodeRaw !== undefined && resultCodeRaw !== null && resultCodeRaw !== ''
      ? parseNumericCode(resultCodeRaw, 'ResultCode')
      : undefined;

  return {
    originatorConversationId: asOptionalString(source.OriginatorConversationID),
    conversationId: asOptionalString(source.ConversationID),
    resultCode,
    resultDesc: asOptionalString(source.ResultDesc),
    raw: payload,
  };
}
