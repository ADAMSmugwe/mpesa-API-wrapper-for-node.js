import { AxiosInstance } from 'axios';
import { ReversalRequest, ReversalResponse, MpesaConfig, RequestOptions } from '../core/types';
import { TokenManager } from '../core/token';
import { validateAmount, validateUrl } from '../core/utils';
import { ValidationError, MissingConfigError } from '../core/errors';
import { authenticatedPost } from '../core/client';

export class ReversalService {
  private readonly httpClient: AxiosInstance;
  private readonly tokenManager: TokenManager;
  private readonly config: MpesaConfig;

  constructor(httpClient: AxiosInstance, tokenManager: TokenManager, config: MpesaConfig) {
    this.httpClient = httpClient;
    this.tokenManager = tokenManager;
    this.config = config;
  }

  public async reverseTransaction(
    params: ReversalRequest,
    requestOptions?: RequestOptions,
  ): Promise<ReversalResponse> {
    this.validateReversalParams(params);

    const {
      transactionId,
      amount,
      receiverParty,
      receiverIdentifierType,
      remarks,
      occasion,
      resultUrl,
      timeoutUrl,
    } = params;

    validateAmount(amount);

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

    const requestBody = {
      Initiator: this.config.initiatorName,
      SecurityCredential: this.config.securityCredential,
      CommandID: 'TransactionReversal',
      TransactionID: transactionId,
      Amount: amount,
      ReceiverParty: receiverParty || this.config.shortcode,
      // Daraja expects the literal spelling `RecieverIdentifierType`
      RecieverIdentifierType: receiverIdentifierType || '11',
      ResultURL: finalResultUrl,
      QueueTimeOutURL: finalTimeoutUrl,
      Remarks: remarks || 'Transaction Reversal',
      Occasion: occasion || 'Reversal',
    };

    return authenticatedPost<ReversalResponse>(
      this.httpClient,
      this.tokenManager,
      '/mpesa/reversal/v1/request',
      requestBody,
      {
        maxRetries: this.config.maxRetries ?? 3,
        idempotent: false,
      },
      requestOptions,
    );
  }

  private validateReversalParams(params: ReversalRequest): void {
    if (!params.transactionId) {
      throw new ValidationError('Transaction ID is required');
    }
    if (params.amount === undefined || params.amount === null) {
      throw new ValidationError('Amount is required');
    }
    if (!this.config.shortcode) {
      throw new MissingConfigError('shortcode');
    }
  }
}

export function createReversalService(
  httpClient: AxiosInstance,
  tokenManager: TokenManager,
  config: MpesaConfig,
): ReversalService {
  return new ReversalService(httpClient, tokenManager, config);
}
