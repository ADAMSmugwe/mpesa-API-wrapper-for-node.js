import { AxiosInstance } from 'axios';
import {
  C2BRegisterRequest,
  C2BRegisterResponse,
  C2BSimulateRequest,
  C2BSimulateResponse,
  MpesaConfig,
  RequestOptions,
} from '../core/types';
import { TokenManager } from '../core/token';
import { formatPhoneNumber, validateAmount, validateUrl } from '../core/utils';
import { ValidationError, MissingConfigError } from '../core/errors';
import { authenticatedPost } from '../core/client';

export class C2BService {
  private readonly httpClient: AxiosInstance;
  private readonly tokenManager: TokenManager;
  private readonly config: MpesaConfig;

  constructor(httpClient: AxiosInstance, tokenManager: TokenManager, config: MpesaConfig) {
    this.httpClient = httpClient;
    this.tokenManager = tokenManager;
    this.config = config;
  }

  public async registerUrls(
    params: C2BRegisterRequest,
    requestOptions?: RequestOptions,
  ): Promise<C2BRegisterResponse> {
    this.validateRegisterParams(params);

    const { validationUrl, confirmationUrl, responseType, shortcode, apiVersion } = params;

    validateUrl(validationUrl, 'validationUrl');
    validateUrl(confirmationUrl, 'confirmationUrl');

    const version = apiVersion ?? 'v2';
    const requestBody = {
      ShortCode: shortcode || this.config.shortcode,
      ResponseType: responseType || 'Completed',
      ConfirmationURL: confirmationUrl,
      ValidationURL: validationUrl,
    };

    return authenticatedPost<C2BRegisterResponse>(
      this.httpClient,
      this.tokenManager,
      `/mpesa/c2b/${version}/registerurl`,
      requestBody,
      {
        maxRetries: this.config.maxRetries ?? 3,
        idempotent: true,
      },
      requestOptions,
    );
  }

  public async simulatePayment(
    params: C2BSimulateRequest,
    requestOptions?: RequestOptions,
  ): Promise<C2BSimulateResponse> {
    this.validateSimulateParams(params);

    const { amount, phone, billRefNumber, commandId } = params;

    validateAmount(amount);
    const formattedPhone = formatPhoneNumber(phone);

    const requestBody = {
      ShortCode: this.config.shortcode,
      CommandID: commandId || 'CustomerPayBillOnline',
      Amount: amount,
      Msisdn: formattedPhone,
      BillRefNumber: billRefNumber || 'TestPayment',
    };

    return authenticatedPost<C2BSimulateResponse>(
      this.httpClient,
      this.tokenManager,
      '/mpesa/c2b/v1/simulate',
      requestBody,
      {
        maxRetries: this.config.maxRetries ?? 3,
        idempotent: true,
      },
      requestOptions,
    );
  }

  private validateRegisterParams(params: C2BRegisterRequest): void {
    if (!params.validationUrl) {
      throw new ValidationError('Validation URL is required');
    }
    if (!params.confirmationUrl) {
      throw new ValidationError('Confirmation URL is required');
    }
    if (!this.config.shortcode) {
      throw new MissingConfigError('shortcode');
    }
  }

  private validateSimulateParams(params: C2BSimulateRequest): void {
    if (params.amount === undefined || params.amount === null) {
      throw new ValidationError('Amount is required');
    }
    if (!params.phone) {
      throw new ValidationError('Phone number is required');
    }
    if (!this.config.shortcode) {
      throw new MissingConfigError('shortcode');
    }
  }
}

export function createC2BService(
  httpClient: AxiosInstance,
  tokenManager: TokenManager,
  config: MpesaConfig,
): C2BService {
  return new C2BService(httpClient, tokenManager, config);
}
