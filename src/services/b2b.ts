import { AxiosInstance } from 'axios';
import { B2BRequest, B2BResponse, MpesaConfig, RequestOptions } from '../core/types';
import { TokenManager } from '../core/token';
import { formatPhoneNumber, isValidShortcode, validateAmount, validateUrl } from '../core/utils';
import { ValidationError, MissingConfigError } from '../core/errors';
import { authenticatedPost } from '../core/client';

export class B2BService {
  private readonly httpClient: AxiosInstance;
  private readonly tokenManager: TokenManager;
  private readonly config: MpesaConfig;

  constructor(httpClient: AxiosInstance, tokenManager: TokenManager, config: MpesaConfig) {
    this.httpClient = httpClient;
    this.tokenManager = tokenManager;
    this.config = config;
  }

  public async sendPayment(
    params: B2BRequest,
    requestOptions?: RequestOptions,
  ): Promise<B2BResponse> {
    this.validateB2BParams(params);

    const {
      amount,
      partyB,
      commandId,
      senderIdentifierType,
      receiverIdentifierType,
      accountReference,
      remarks,
      requester,
      resultUrl,
      timeoutUrl,
    } = params;

    validateAmount(amount);

    const effectiveCommandId = commandId || 'BusinessPayBill';
    if (effectiveCommandId === 'BusinessPayBill' && !accountReference) {
      throw new ValidationError('accountReference is required for BusinessPayBill B2B payments');
    }

    const formattedRequester = requester ? formatPhoneNumber(requester) : undefined;

    const finalResultUrl = resultUrl || this.config.resultUrl;
    const finalTimeoutUrl = timeoutUrl || this.config.timeoutUrl;

    if (!finalResultUrl) {
      throw new ValidationError('Result URL is required');
    }
    if (!finalTimeoutUrl) {
      throw new ValidationError('Timeout URL is required');
    }

    validateUrl(finalResultUrl, 'resultUrl');
    validateUrl(finalTimeoutUrl, 'timeoutUrl');

    if (!this.config.initiatorName) {
      throw new MissingConfigError('initiatorName');
    }
    if (!this.config.securityCredential) {
      throw new MissingConfigError('securityCredential');
    }

    const requestBody: Record<string, unknown> = {
      Initiator: this.config.initiatorName,
      SecurityCredential: this.config.securityCredential,
      CommandID: effectiveCommandId,
      SenderIdentifierType: senderIdentifierType || '4',
      // Daraja expects the literal spelling `RecieverIdentifierType`
      RecieverIdentifierType: receiverIdentifierType || '4',
      Amount: amount,
      PartyA: this.config.shortcode,
      PartyB: partyB,
      Remarks: remarks || 'B2B Payment',
      QueueTimeOutURL: finalTimeoutUrl,
      ResultURL: finalResultUrl,
    };

    if (accountReference) {
      requestBody.AccountReference = accountReference;
    }
    if (formattedRequester) {
      requestBody.Requester = formattedRequester;
    }

    return authenticatedPost<B2BResponse>(
      this.httpClient,
      this.tokenManager,
      '/mpesa/b2b/v1/paymentrequest',
      requestBody,
      {
        maxRetries: this.config.maxRetries ?? 3,
        idempotent: false,
      },
      requestOptions,
    );
  }

  private validateB2BParams(params: B2BRequest): void {
    if (params.amount === undefined || params.amount === null) {
      throw new ValidationError('Amount is required');
    }
    if (!params.partyB || !isValidShortcode(params.partyB)) {
      throw new ValidationError('Valid partyB shortcode (5-7 digits) is required');
    }
    if (!this.config.shortcode) {
      throw new MissingConfigError('shortcode');
    }
  }
}

export function createB2BService(
  httpClient: AxiosInstance,
  tokenManager: TokenManager,
  config: MpesaConfig,
): B2BService {
  return new B2BService(httpClient, tokenManager, config);
}
