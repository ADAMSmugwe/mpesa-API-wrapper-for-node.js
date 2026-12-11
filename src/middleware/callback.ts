import { Request, Response, NextFunction } from 'express';
import * as crypto from 'crypto';

export interface MpesaCallbackData {
  MerchantRequestID?: string;
  CheckoutRequestID?: string;
  ResultCode: number;
  ResultDesc: string;
  CallbackMetadata?: {
    Item: Array<{ Name: string; Value: string | number }>;
  };
  metadata?: Record<string, string | number>;
}

export interface MpesaRequest extends Request {
  mpesa?: MpesaCallbackData;
  rawBody?: string | Buffer;
}

/**
 * Security options for the callback middlewares.
 *
 * Safaricom Daraja does **not** sign callbacks. The protections that actually work are:
 * 1. `secretToken` – embed a long random token in the callback URL you register
 *    (e.g. `https://api.example.com/mpesa/callback?token=<secret>`) and reject requests without it.
 * 2. `allowedIps` – only accept callbacks from Safaricom's published callback IP ranges
 *    (make sure `req.ip` is correct behind proxies via Express `trust proxy`).
 * 3. Before fulfilling an order, confirm the payment server-side with
 *    `mpesa.stkQuery()` / `mpesa.transactionStatus()` instead of trusting the callback body alone.
 */
export interface MpesaMiddlewareOptions {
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

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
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

function normalizeIp(ip?: string): string {
  if (!ip) {
    return '';
  }
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

interface SecurityFailure {
  status: number;
  code: number | string;
  description: string;
}

function runCallbackSecurityChecks(
  req: MpesaRequest,
  options: MpesaMiddlewareOptions,
  isC2B: boolean,
): SecurityFailure | null {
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
    const clientIp = normalizeIp(req.ip || req.socket?.remoteAddress);
    const normalizedAllowed = allowedIps.map((ip) => normalizeIp(ip));
    if (!clientIp || !normalizedAllowed.includes(clientIp)) {
      return {
        status: 403,
        code: isC2B ? 'C2B00016' : 1,
        description: 'Forbidden: IP address not allowed',
      };
    }
  }

  if (secretToken) {
    const queryValue = req.query?.[tokenQueryParam];
    const headerValue = req.headers?.[tokenHeader.toLowerCase()];
    const providedToken =
      typeof queryValue === 'string'
        ? queryValue
        : typeof headerValue === 'string'
          ? headerValue
          : '';

    if (!providedToken || !timingSafeStringEqual(providedToken, secretToken)) {
      return {
        status: 401,
        code: isC2B ? 'C2B00017' : 1,
        description: 'Unauthorized: Invalid or missing secret token',
      };
    }
  }

  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return {
      status: 400,
      code: isC2B ? 'C2B00011' : 1,
      description: 'Invalid request: Missing or malformed callback body',
    };
  }

  if (verifySignature) {
    if (!secretKey) {
      return {
        status: 500,
        code: isC2B ? 'C2B00012' : 1,
        description: isC2B
          ? 'Server configuration error'
          : 'Server configuration error: Secret key not provided',
      };
    }

    const rawSigHeader = req.headers?.[signatureHeader.toLowerCase()];
    const signature = typeof rawSigHeader === 'string' ? rawSigHeader : '';

    if (!signature) {
      return {
        status: 401,
        code: isC2B ? 'C2B00013' : 1,
        description: isC2B ? 'Missing signature' : 'Missing signature header',
      };
    }

    const payload = req.rawBody !== undefined ? req.rawBody : JSON.stringify(req.body);
    if (!verifyCallbackSignature(payload, signature, secretKey)) {
      return {
        status: 401,
        code: isC2B ? 'C2B00014' : 1,
        description: 'Invalid signature',
      };
    }
  }

  return null;
}

export function mpesaCallbackMiddleware(options: MpesaMiddlewareOptions = {}) {
  return (req: MpesaRequest, res: Response, next: NextFunction): void => {
    try {
      const failure = runCallbackSecurityChecks(req, options, false);
      if (failure) {
        res.status(failure.status).json({
          ResultCode: failure.code,
          ResultDesc: failure.description,
        });
        return;
      }

      const { Body } = req.body as {
        Body?: {
          stkCallback?: {
            MerchantRequestID: string;
            CheckoutRequestID: string;
            ResultCode: number;
            ResultDesc: string;
            CallbackMetadata?: {
              Item: Array<{ Name: string; Value: string | number }>;
            };
          };
        };
      };

      if (!Body) {
        res.status(400).json({
          ResultCode: 1,
          ResultDesc: 'Invalid callback structure: Missing Body',
        });
        return;
      }

      const { stkCallback } = Body;

      if (!stkCallback) {
        req.mpesa = {
          ResultCode: -1,
          ResultDesc: 'Invalid callback: Missing stkCallback',
        };
        next();
        return;
      }

      const callbackData: MpesaCallbackData = {
        MerchantRequestID: stkCallback.MerchantRequestID,
        CheckoutRequestID: stkCallback.CheckoutRequestID,
        ResultCode: stkCallback.ResultCode,
        ResultDesc: stkCallback.ResultDesc,
        CallbackMetadata: stkCallback.CallbackMetadata,
      };

      if (stkCallback.CallbackMetadata && stkCallback.CallbackMetadata.Item) {
        const metadata: Record<string, string | number> = {};

        for (const item of stkCallback.CallbackMetadata.Item) {
          metadata[item.Name] = item.Value;
        }

        callbackData.metadata = metadata;
      }

      req.mpesa = callbackData;
      next();
    } catch {
      res.status(500).json({
        ResultCode: 1,
        ResultDesc: 'Internal server error processing callback',
      });
    }
  };
}

export function c2bCallbackMiddleware(options: MpesaMiddlewareOptions = {}) {
  return (req: MpesaRequest, res: Response, next: NextFunction): void => {
    try {
      const failure = runCallbackSecurityChecks(req, options, true);
      if (failure) {
        res.status(failure.status).json({
          ResultCode: failure.code,
          ResultDesc: failure.description,
        });
        return;
      }

      const { TransactionType, TransID, TransAmount, BusinessShortCode, BillRefNumber, MSISDN } =
        req.body as Record<string, string | number>;

      req.mpesa = {
        ResultCode: 0,
        ResultDesc: 'Success',
        metadata: {
          TransactionType,
          TransID,
          TransAmount,
          BusinessShortCode,
          BillRefNumber,
          MSISDN,
        },
      };

      next();
    } catch {
      res.status(500).json({
        ResultCode: 'C2B00015',
        ResultDesc: 'Internal server error processing callback',
      });
    }
  };
}
