import { AxiosInstance } from 'axios';
import {
  StkPushRequest,
  StkPushResponse,
  StkQueryRequest,
  StkQueryResponse,
  MpesaConfig,
  RequestOptions,
} from '../core/types';
import { TokenManager } from '../core/token';
import {
  formatPhoneNumber,
  validateAmount,
  generateTimestamp,
  generatePassword,
  validateUrl,
} from '../core/utils';
import { MissingConfigError, ValidationError } from '../core/errors';
import { authenticatedPost } from '../core/client';

export class StkService {
  private readonly httpClient: AxiosInstance;
  private readonly tokenManager: TokenManager;
  private readonly config: MpesaConfig;

  constructor(httpClient: AxiosInstance, tokenManager: TokenManager, config: MpesaConfig) {
    this.httpClient = httpClient;
    this.tokenManager = tokenManager;
    this.config = config;
  }

  public async initiateSTKPush(
    params: StkPushRequest,
    requestOptions?: RequestOptions,
  ): Promise<StkPushResponse> {
    this.validateSTKPushParams(params);

    const {
      amount,
      phone,
      accountReference,
      transactionDesc,
      callbackUrl,
      tillNumber,
      transactionType,
      partyB,
    } = params;

    validateAmount(amount);
    const formattedPhone = formatPhoneNumber(phone);

    const finalCallbackUrl = callbackUrl || this.config.callbackUrl;
    if (!finalCallbackUrl) {
      throw new ValidationError('Callback URL is required');
    }
    validateUrl(finalCallbackUrl, 'callbackUrl');

    const resolvedTransactionType =
      transactionType ?? (tillNumber ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline');

    if (
      resolvedTransactionType !== 'CustomerPayBillOnline' &&
      resolvedTransactionType !== 'CustomerBuyGoodsOnline'
    ) {
      throw new ValidationError(
        `Invalid transactionType: ${String(resolvedTransactionType)}. Must be CustomerPayBillOnline or CustomerBuyGoodsOnline`,
      );
    }

    const resolvedPartyB = partyB || tillNumber || this.config.shortcode;
    const timestamp = generateTimestamp();
    const password = generatePassword(this.config.shortcode, this.config.passkey, timestamp);

    const requestBody = {
      BusinessShortCode: this.config.shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: resolvedTransactionType,
      Amount: amount,
      PartyA: formattedPhone,
      PartyB: resolvedPartyB,
      PhoneNumber: formattedPhone,
      CallBackURL: finalCallbackUrl,
      AccountReference: accountReference,
      TransactionDesc: transactionDesc || accountReference,
    };

    return authenticatedPost<StkPushResponse>(
      this.httpClient,
      this.tokenManager,
      '/mpesa/stkpush/v1/processrequest',
      requestBody,
      {
        maxRetries: this.config.maxRetries ?? 3,
        idempotent: false,
      },
      requestOptions,
    );
  }

  public async querySTKPush(
    params: StkQueryRequest,
    requestOptions?: RequestOptions,
  ): Promise<StkQueryResponse> {
    const { checkoutRequestId } = params;

    if (!checkoutRequestId) {
      throw new ValidationError('CheckoutRequestID is required');
    }

    const timestamp = generateTimestamp();
    const password = generatePassword(this.config.shortcode, this.config.passkey, timestamp);

    const requestBody = {
      BusinessShortCode: this.config.shortcode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    };

    return authenticatedPost<StkQueryResponse>(
      this.httpClient,
      this.tokenManager,
      '/mpesa/stkpushquery/v1/query',
      requestBody,
      {
        maxRetries: this.config.maxRetries ?? 3,
        idempotent: true,
      },
      requestOptions,
    );
  }

  private validateSTKPushParams(params: StkPushRequest): void {
    if (params.amount === undefined || params.amount === null) {
      throw new ValidationError('Amount is required');
    }
    if (!params.phone) {
      throw new ValidationError('Phone number is required');
    }
    if (!params.accountReference) {
      throw new ValidationError('Account reference is required');
    }
    if (!this.config.shortcode) {
      throw new MissingConfigError('shortcode');
    }
    if (!this.config.passkey) {
      throw new MissingConfigError('passkey');
    }
  }
}

export function createStkService(
  httpClient: AxiosInstance,
  tokenManager: TokenManager,
  config: MpesaConfig,
): StkService {
  return new StkService(httpClient, tokenManager, config);
}
