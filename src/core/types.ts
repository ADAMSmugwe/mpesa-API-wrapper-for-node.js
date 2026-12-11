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
  logger?: MpesaLogger;
  hooks?: MpesaHooks;
}

export interface MpesaLogger {
  debug?(message: string, meta?: Record<string, unknown>): void;
  info?(message: string, meta?: Record<string, unknown>): void;
  warn?(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, meta?: Record<string, unknown>): void;
}

export interface MpesaRequestEvent {
  requestId: string;
  method: string;
  endpoint: string;
  environment: MpesaEnvironment;
  attempt: number;
}

export interface MpesaResponseEvent {
  requestId: string;
  method: string;
  endpoint: string;
  environment: MpesaEnvironment;
  durationMs: number;
  statusCode: number;
  attempt: number;
}

export interface MpesaErrorEvent {
  requestId: string;
  method: string;
  endpoint: string;
  environment: MpesaEnvironment;
  durationMs: number;
  statusCode?: number;
  attempt: number;
  error: unknown;
}

export interface MpesaRetryEvent {
  requestId: string;
  method: string;
  endpoint: string;
  environment: MpesaEnvironment;
  attempt: number;
  delayMs: number;
  error: unknown;
}

export interface MpesaTokenRefreshEvent {
  environment: MpesaEnvironment;
  expiresInSeconds: number;
  cached: boolean;
  durationMs: number;
}

export interface MpesaHooks {
  onRequest?(event: MpesaRequestEvent): void;
  onResponse?(event: MpesaResponseEvent): void;
  onError?(event: MpesaErrorEvent): void;
  onRetry?(event: MpesaRetryEvent): void;
  onTokenRefresh?(event: MpesaTokenRefreshEvent): void;
}

export interface RequestOptions {
  requestId?: string;
  timeout?: number;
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

/**
 * Daraja identifier type:
 * - `'1'`: MSISDN
 * - `'2'`: Till Number
 * - `'4'`: Organization Shortcode (PayBill)
 */
export type IdentifierType = '1' | '2' | '4';

export interface AccountBalanceRequest {
  partyA?: string;
  identifierType?: IdentifierType;
  remarks?: string;
  resultUrl?: string;
  timeoutUrl?: string;
}

export interface AccountBalanceResponse {
  OriginatorConversationID: string;
  ConversationID: string;
  ResponseCode: string;
  ResponseDescription: string;
}

export interface ReversalRequest {
  transactionId: string;
  amount: number;
  receiverParty?: string;
  receiverIdentifierType?: '1' | '2' | '4' | '11';
  remarks?: string;
  occasion?: string;
  resultUrl?: string;
  timeoutUrl?: string;
}

export interface ReversalResponse {
  OriginatorConversationID: string;
  ConversationID: string;
  ResponseCode: string;
  ResponseDescription: string;
}

export type B2BCommandId =
  | 'BusinessPayBill'
  | 'BusinessBuyGoods'
  | 'DisburseFundsToBusiness'
  | 'BusinessToBusinessTransfer'
  | 'MerchantToMerchantTransfer';

export interface B2BRequest {
  amount: number;
  partyB: string;
  commandId?: B2BCommandId;
  senderIdentifierType?: IdentifierType;
  receiverIdentifierType?: IdentifierType;
  accountReference?: string;
  remarks?: string;
  requester?: string;
  resultUrl?: string;
  timeoutUrl?: string;
}

export interface B2BResponse {
  OriginatorConversationID: string;
  ConversationID: string;
  ResponseCode: string;
  ResponseDescription: string;
}

/**
 * Dynamic QR transaction code:
 * - `'BG'`: Pay Merchant (Buy Goods)
 * - `'WA'`: Withdraw Cash at Agent Till
 * - `'PB'`: Paybill or Business number
 * - `'SM'`: Send Money (Mobile number)
 * - `'SB'`: Send to Business (Pochi La Biashara)
 */
export type QrTransactionCode = 'BG' | 'WA' | 'PB' | 'SM' | 'SB';

export interface DynamicQrRequest {
  merchantName: string;
  refNo: string;
  amount: number;
  trxCode: QrTransactionCode;
  cpi?: string;
  size?: string;
}

export interface DynamicQrResponse {
  ResponseCode: string;
  RequestID: string;
  ResponseDescription: string;
  QRCode: string;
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
