import { AxiosInstance } from 'axios';
import {
  TransactionStatusRequest,
  TransactionStatusResponse,
  MpesaConfig,
  RequestOptions,
} from '../core/types';
import { TokenManager } from '../core/token';
import { validateUrl } from '../core/utils';
import { ValidationError, MissingConfigError } from '../core/errors';
import { authenticatedPost } from '../core/client';

export class TransactionStatusService {
  private readonly httpClient: AxiosInstance;
  private readonly tokenManager: TokenManager;
  private readonly config: MpesaConfig;

  constructor(httpClient: AxiosInstance, tokenManager: TokenManager, config: MpesaConfig) {
    this.httpClient = httpClient;
    this.tokenManager = tokenManager;
    this.config = config;
  }

  public async queryStatus(
    params: TransactionStatusRequest,
    requestOptions?: RequestOptions,
  ): Promise<TransactionStatusResponse> {
    this.validateStatusParams(params);

    const { transactionId, occasion, remarks, resultUrl, timeoutUrl } = params;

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
      CommandID: 'TransactionStatusQuery',
      TransactionID: transactionId,
      PartyA: this.config.shortcode,
      IdentifierType: '4',
      ResultURL: finalResultUrl,
      QueueTimeOutURL: finalTimeoutUrl,
      Remarks: remarks || 'Transaction Status Query',
      Occasion: occasion || 'Query',
    };

    return authenticatedPost<TransactionStatusResponse>(
      this.httpClient,
      this.tokenManager,
      '/mpesa/transactionstatus/v1/query',
      requestBody,
      {
        maxRetries: this.config.maxRetries ?? 3,
        idempotent: true,
      },
      requestOptions,
    );
  }

  private validateStatusParams(params: TransactionStatusRequest): void {
    if (!params.transactionId) {
      throw new ValidationError('Transaction ID is required');
    }
    if (!this.config.shortcode) {
      throw new MissingConfigError('shortcode');
    }
  }
}

export function createTransactionStatusService(
  httpClient: AxiosInstance,
  tokenManager: TokenManager,
  config: MpesaConfig,
): TransactionStatusService {
  return new TransactionStatusService(httpClient, tokenManager, config);
}
