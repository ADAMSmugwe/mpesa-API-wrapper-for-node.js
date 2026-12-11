import { TokenStorage } from './token-storage';

export type MpesaEnvironment = 'sandbox' | 'production';

export interface MpesaConfig {
  /**
   * Daraja app Consumer Key (from https://developer.safaricom.co.ke).
   * Required unless the deprecated `cKey` alias is provided.
   */
  consumerKey?: string;
  /**
   * Daraja app Consumer Secret.
   * Required unless the deprecated `cSecret` alias is provided.
   */
  consumerSecret?: string;
  /**
   * Target Daraja environment.
   * Required unless the deprecated `env` alias is provided.
   */
  environment?: MpesaEnvironment;
  /** @deprecated Use `consumerKey` instead. Kept for backward compatibility with v2.0.0. */
  cKey?: string;
  /** @deprecated Use `consumerSecret` instead. Kept for backward compatibility with v2.0.0. */
  cSecret?: string;
  /** @deprecated Use `environment` instead. Kept for backward compatibility with v2.0.0. */
  env?: MpesaEnvironment;
  shortcode: string;
  passkey: string;
  initiatorName?: string;
  securityCredential?: string;
  autoRefreshToken?: boolean;
  maxRetries?: number;
  timeout?: number;
  tokenStorage?: TokenStorage;
  callbackUrl?: string;
  resultUrl?: string;
  timeoutUrl?: string;
}

/**
 * Credentials/environment after resolving canonical fields and deprecated aliases.
 * Canonical fields always win when both are provided.
 */
export interface ResolvedMpesaCredentials {
  consumerKey: string | undefined;
  consumerSecret: string | undefined;
  environment: MpesaEnvironment | undefined;
}

export interface TokenResponse {
  access_token: string;
  expires_in: string;
}

export interface CachedToken {
  token: string;
  expiresAt: number;
}

export interface StkPushRequest {
  amount: number;
  phone: string;
  accountReference: string;
  transactionDesc?: string;
  callbackUrl?: string;
  tillNumber?: string;
  transactionType?: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
  partyB?: string;
}

export interface StkPushResponse {
  MerchantRequestID: string;
  CheckoutRequestID: string;
  ResponseCode: string;
  ResponseDescription: string;
  CustomerMessage: string;
}

export interface StkQueryRequest {
  checkoutRequestId: string;
}

export interface StkQueryResponse {
  ResponseCode: string;
  ResponseDescription: string;

  MerchantRequestID: string;
  CheckoutRequestID: string;
  ResultCode: string;
  ResultDesc: string;
}

export interface C2BRegisterRequest {
  validationUrl: string;
  confirmationUrl: string;
  responseType?: 'Completed' | 'Cancelled';
  shortcode?: string;
  apiVersion?: 'v1' | 'v2';
}

export interface C2BRegisterResponse {
  OriginatorCoversationID: string;
  ResponseCode: string;
  ResponseDescription: string;
}

export interface C2BSimulateRequest {
  amount: number;
  phone: string;
  billRefNumber?: string;
  commandId?: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
}

export interface C2BSimulateResponse {
  OriginatorCoversationID: string;
  ResponseCode: string;
  ResponseDescription: string;
}

export interface B2CRequest {
  amount: number;
  phone: string;
  commandId?: 'BusinessPayment' | 'SalaryPayment' | 'PromotionPayment';
  occasion?: string;
  remarks?: string;
  resultUrl?: string;
  timeoutUrl?: string;
  originatorConversationId?: string;
}

export interface B2CResponse {
  ConversationID: string;
  OriginatorConversationID: string;
  ResponseCode: string;
  ResponseDescription: string;
}

export interface TransactionStatusRequest {
  transactionId: string;
  occasion?: string;
  remarks?: string;
  resultUrl?: string;
  timeoutUrl?: string;
}

export interface TransactionStatusResponse {
  OriginatorConversationID: string;
  ConversationID: string;
  ResponseCode: string;
  ResponseDescription: string;
}

export interface MpesaApiResponse {
  ResponseCode?: string;
  ResponseDescription?: string;
  errorCode?: string;
  errorMessage?: string;
  [key: string]: unknown;
}

export interface RetryConfig {
  maxRetries: number;
  initialDelay: number;
  maxDelay: number;
  backoffMultiplier: number;
}

export interface CallbackMetadataItem {
  Name: string;
  Value: string | number;
}

export interface MpesaCallback {
  Body: {
    stkCallback?: {
      MerchantRequestID: string;
      CheckoutRequestID: string;
      ResultCode: number;
      ResultDesc: string;
      CallbackMetadata?: {
        Item: CallbackMetadataItem[];
      };
    };
  };
}
