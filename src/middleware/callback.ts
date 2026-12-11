import { Request, Response, NextFunction } from 'express';
import {
  CallbackSecurityOptions,
  parseC2bCallback,
  parseStkCallback,
  verifyCallbackRequest,
  verifyCallbackSignature,
} from '../callbacks/parsers';
import { ValidationError } from '../core/errors';

export { verifyCallbackSignature };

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
 * Security options for the Express callback middlewares.
 * Alias of `CallbackSecurityOptions`.
 */
export type MpesaMiddlewareOptions = CallbackSecurityOptions;

interface SecurityFailure {
  status: number;
  code: number | string;
  description: string;
}

function mapVerificationFailure(
  req: MpesaRequest,
  options: MpesaMiddlewareOptions,
  isC2B: boolean,
): SecurityFailure | null {
  const result = verifyCallbackRequest(
    {
      headers: req.headers as Record<string, string | string[] | undefined>,
      query: req.query as Record<string, unknown>,
      ip: req.ip || req.socket?.remoteAddress,
      rawBody: req.rawBody,
      body: req.body,
    },
    options,
  );

  if (result.valid) {
    return null;
  }

  const status = result.statusCode ?? 400;
  if (!isC2B) {
    return {
      status,
      code: 1,
      description: result.reason ?? 'Unauthorized callback',
    };
  }

  let c2bCode = 'C2B00011';
  let c2bDesc = result.reason ?? 'Invalid callback';

  if (status === 403) {
    c2bCode = 'C2B00016';
  } else if (result.reason?.includes('secret token')) {
    c2bCode = 'C2B00017';
  } else if (status === 500) {
    c2bCode = 'C2B00012';
    c2bDesc = 'Server configuration error';
  } else if (result.reason === 'Missing signature header') {
    c2bCode = 'C2B00013';
    c2bDesc = 'Missing signature';
  } else if (result.reason === 'Invalid signature') {
    c2bCode = 'C2B00014';
  }

  return {
    status,
    code: c2bCode,
    description: c2bDesc,
  };
}

export function mpesaCallbackMiddleware(options: MpesaMiddlewareOptions = {}) {
  return (req: MpesaRequest, res: Response, next: NextFunction): void => {
    try {
      const failure = mapVerificationFailure(req, options, false);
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

      if (!Body.stkCallback) {
        req.mpesa = {
          ResultCode: -1,
          ResultDesc: 'Invalid callback: Missing stkCallback',
        };
        next();
        return;
      }

      const parsed = parseStkCallback(req.body);
      const callbackData: MpesaCallbackData = {
        MerchantRequestID: parsed.merchantRequestId,
        CheckoutRequestID: parsed.checkoutRequestId,
        ResultCode: parsed.resultCode,
        ResultDesc: parsed.resultDesc,
        CallbackMetadata: Body.stkCallback.CallbackMetadata,
      };

      if (Body.stkCallback.CallbackMetadata && Body.stkCallback.CallbackMetadata.Item) {
        callbackData.metadata = parsed.metadata;
      }

      req.mpesa = callbackData;
      next();
    } catch (error) {
      if (error instanceof ValidationError) {
        res.status(400).json({
          ResultCode: 1,
          ResultDesc: 'Invalid callback structure',
        });
        return;
      }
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
      const failure = mapVerificationFailure(req, options, true);
      if (failure) {
        res.status(failure.status).json({
          ResultCode: failure.code,
          ResultDesc: failure.description,
        });
        return;
      }

      const parsed = parseC2bCallback(req.body);
      const raw = req.body as Record<string, string | number>;

      req.mpesa = {
        ResultCode: 0,
        ResultDesc: 'Success',
        metadata: {
          TransactionType: raw.TransactionType ?? parsed.transactionType,
          TransID: raw.TransID ?? parsed.transId,
          TransAmount: raw.TransAmount,
          BusinessShortCode: raw.BusinessShortCode,
          BillRefNumber: raw.BillRefNumber,
          MSISDN: raw.MSISDN,
        },
      };

      next();
    } catch (error) {
      if (error instanceof ValidationError) {
        res.status(400).json({
          ResultCode: 'C2B00011',
          ResultDesc: 'Invalid callback structure',
        });
        return;
      }
      res.status(500).json({
        ResultCode: 'C2B00015',
        ResultDesc: 'Internal server error processing callback',
      });
    }
  };
}
