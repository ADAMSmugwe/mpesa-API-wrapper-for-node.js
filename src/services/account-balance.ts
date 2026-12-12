import { AxiosInstance } from 'axios';
import {
  AccountBalanceRequest,
  AccountBalanceResponse,
  MpesaConfig,
  RequestOptions,
} from '../core/types';
import { TokenManager } from '../core/token';
import { validateUrl } from '../core/utils';
import { ValidationError, MissingConfigError } from '../core/errors';
import { authenticatedPost } from '../core/client';

export class AccountBalanceService {
  private readonly httpClient: AxiosInstance;
  private readonly tokenManager: TokenManager;
  private readonly config: MpesaConfig;

  constructor(httpClient: AxiosInstance, tokenManager: TokenManager, config: MpesaConfig) {
    this.httpClient = httpClient;
    this.tokenManager = tokenManager;
    this.config = config;
  }

  public async queryBalance(
    params: AccountBalanceRequest = {},
    requestOptions?: RequestOptions,
  ): Promise<AccountBalanceResponse> {
    if (!this.config.shortcode) {
      throw new MissingConfigError('shortcode');
    }

    const { partyA, identifierType, remarks, resultUrl, timeoutUrl } = params;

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
      CommandID: 'AccountBalance',
      PartyA: partyA || this.config.shortcode,
      IdentifierType: identifierType || '4',
      Remarks: remarks || 'Account Balance Query',
      QueueTimeOutURL: finalTimeoutUrl,
      ResultURL: finalResultUrl,
    };

    return authenticatedPost<AccountBalanceResponse>(
      this.httpClient,
      this.tokenManager,
      '/mpesa/accountbalance/v1/query',
      requestBody,
      {
        maxRetries: this.config.maxRetries ?? 3,
        idempotent: true,
      },
      requestOptions,
    );
  }
}

export function createAccountBalanceService(
  httpClient: AxiosInstance,
  tokenManager: TokenManager,
  config: MpesaConfig,
): AccountBalanceService {
  return new AccountBalanceService(httpClient, tokenManager, config);
}
