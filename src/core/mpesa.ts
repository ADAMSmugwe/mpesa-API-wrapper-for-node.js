import { AxiosInstance } from 'axios';
import {
  MpesaConfig,
  StkPushRequest,
  StkPushResponse,
  StkQueryRequest,
  StkQueryResponse,
  C2BRegisterRequest,
  C2BRegisterResponse,
  C2BSimulateRequest,
  C2BSimulateResponse,
  B2CRequest,
  B2CResponse,
  TransactionStatusRequest,
  TransactionStatusResponse,
  AccountBalanceRequest,
  AccountBalanceResponse,
  ReversalRequest,
  ReversalResponse,
  B2BRequest,
  B2BResponse,
  DynamicQrRequest,
  DynamicQrResponse,
  MpesaEnvironment,
  RequestOptions,
} from './types';

import { createHttpClient } from './client';
import { createTokenManager, TokenManager } from './token';
import { createStkService, StkService } from '../services/stk';
import { createC2BService, C2BService } from '../services/c2b';
import { createB2CService, B2CService } from '../services/b2c';
import { createTransactionStatusService, TransactionStatusService } from '../services/status';
import { createAccountBalanceService, AccountBalanceService } from '../services/account-balance';
import { createReversalService, ReversalService } from '../services/reversal';
import { createB2BService, B2BService } from '../services/b2b';
import { createQrService, QrService } from '../services/qr';
import { MissingConfigError, InvalidEnvironmentError } from './errors';
import { isValidShortcode } from './utils';
import { resolveCredentials } from './config';

export class Mpesa {
  private readonly config: MpesaConfig;
  private readonly httpClient: AxiosInstance;
  private readonly tokenManager: TokenManager;
  private readonly stkService: StkService;
  private readonly c2bService: C2BService;
  private readonly b2cService: B2CService;
  private readonly statusService: TransactionStatusService;
  private readonly accountBalanceService: AccountBalanceService;
  private readonly reversalService: ReversalService;
  private readonly b2bService: B2BService;
  private readonly qrService: QrService;

  constructor(config: MpesaConfig) {
    const credentials = this.validateConfig(config);

    this.config = {
      ...config,
      consumerKey: credentials.consumerKey,
      consumerSecret: credentials.consumerSecret,
      environment: credentials.environment,
      autoRefreshToken: config.autoRefreshToken ?? true,
      maxRetries: config.maxRetries ?? 3,
      timeout: config.timeout ?? 30000,
    };

    this.httpClient = createHttpClient(this.config);

    this.tokenManager = createTokenManager(this.httpClient, this.config);

    this.stkService = createStkService(this.httpClient, this.tokenManager, this.config);
    this.c2bService = createC2BService(this.httpClient, this.tokenManager, this.config);
    this.b2cService = createB2CService(this.httpClient, this.tokenManager, this.config);
    this.statusService = createTransactionStatusService(
      this.httpClient,
      this.tokenManager,
      this.config,
    );
    this.accountBalanceService = createAccountBalanceService(
      this.httpClient,
      this.tokenManager,
      this.config,
    );
    this.reversalService = createReversalService(this.httpClient, this.tokenManager, this.config);
    this.b2bService = createB2BService(this.httpClient, this.tokenManager, this.config);
    this.qrService = createQrService(this.httpClient, this.tokenManager, this.config);
  }

  public async stkPush(
    params: StkPushRequest,
    requestOptions?: RequestOptions,
  ): Promise<StkPushResponse> {
    return this.stkService.initiateSTKPush(params, requestOptions);
  }

  public async stkQuery(
    params: StkQueryRequest,
    requestOptions?: RequestOptions,
  ): Promise<StkQueryResponse> {
    return this.stkService.querySTKPush(params, requestOptions);
  }

  public async c2bRegister(
    params: C2BRegisterRequest,
    requestOptions?: RequestOptions,
  ): Promise<C2BRegisterResponse> {
    return this.c2bService.registerUrls(params, requestOptions);
  }

  public async c2bSimulate(
    params: C2BSimulateRequest,
    requestOptions?: RequestOptions,
  ): Promise<C2BSimulateResponse> {
    return this.c2bService.simulatePayment(params, requestOptions);
  }

  public async b2c(params: B2CRequest, requestOptions?: RequestOptions): Promise<B2CResponse> {
    return this.b2cService.sendPayment(params, requestOptions);
  }

  public async transactionStatus(
    params: TransactionStatusRequest,
    requestOptions?: RequestOptions,
  ): Promise<TransactionStatusResponse> {
    return this.statusService.queryStatus(params, requestOptions);
  }

  public async accountBalance(
    params: AccountBalanceRequest = {},
    requestOptions?: RequestOptions,
  ): Promise<AccountBalanceResponse> {
    return this.accountBalanceService.queryBalance(params, requestOptions);
  }

  public async reverseTransaction(
    params: ReversalRequest,
    requestOptions?: RequestOptions,
  ): Promise<ReversalResponse> {
    return this.reversalService.reverseTransaction(params, requestOptions);
  }

  public async b2b(params: B2BRequest, requestOptions?: RequestOptions): Promise<B2BResponse> {
    return this.b2bService.sendPayment(params, requestOptions);
  }

  public async generateQr(
    params: DynamicQrRequest,
    requestOptions?: RequestOptions,
  ): Promise<DynamicQrResponse> {
    return this.qrService.generateQr(params, requestOptions);
  }

  public async getAccessToken(): Promise<string> {
    return this.tokenManager.getToken();
  }

  public async refreshAccessToken(): Promise<string> {
    return this.tokenManager.refreshToken();
  }

  public clearTokenCache(): void {
    void this.tokenManager.clearCache();
  }

  public getTokenExpiry(): number | null {
    return this.tokenManager.getTokenExpiry();
  }

  private validateConfig(config: MpesaConfig): {
    consumerKey: string;
    consumerSecret: string;
    environment: MpesaEnvironment;
  } {
    if (!config || typeof config !== 'object') {
      throw new MissingConfigError('config');
    }

    const { consumerKey, consumerSecret, environment } = resolveCredentials(config);

    if (!consumerKey) {
      throw new MissingConfigError('consumerKey');
    }
    if (!consumerSecret) {
      throw new MissingConfigError('consumerSecret');
    }
    if (!config.shortcode) {
      throw new MissingConfigError('shortcode');
    }
    if (!config.passkey) {
      throw new MissingConfigError('passkey');
    }
    if (!environment) {
      throw new MissingConfigError('environment');
    }

    if (environment !== 'sandbox' && environment !== 'production') {
      throw new InvalidEnvironmentError(environment);
    }

    if (!isValidShortcode(config.shortcode)) {
      throw new MissingConfigError('shortcode (must be 5-7 digits)');
    }

    return { consumerKey, consumerSecret, environment };
  }
}
