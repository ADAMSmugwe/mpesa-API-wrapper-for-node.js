import { AxiosInstance } from 'axios';
import {
  DynamicQrRequest,
  DynamicQrResponse,
  MpesaConfig,
  QrTransactionCode,
  RequestOptions,
} from '../core/types';
import { TokenManager } from '../core/token';
import { validateAmount } from '../core/utils';
import { ValidationError } from '../core/errors';
import { authenticatedPost } from '../core/client';

const VALID_TRX_CODES: readonly QrTransactionCode[] = ['BG', 'WA', 'PB', 'SM', 'SB'];

export class QrService {
  private readonly httpClient: AxiosInstance;
  private readonly tokenManager: TokenManager;
  private readonly config: MpesaConfig;

  constructor(httpClient: AxiosInstance, tokenManager: TokenManager, config: MpesaConfig) {
    this.httpClient = httpClient;
    this.tokenManager = tokenManager;
    this.config = config;
  }

  public async generateQr(
    params: DynamicQrRequest,
    requestOptions?: RequestOptions,
  ): Promise<DynamicQrResponse> {
    this.validateQrParams(params);

    const { merchantName, refNo, amount, trxCode, cpi, size } = params;

    validateAmount(amount);

    const finalCpi = cpi || this.config.shortcode;
    if (!finalCpi) {
      throw new ValidationError('CPI (shortcode or mobile/till identifier) is required');
    }

    const finalSize = size ?? '300';
    if (!/^\d+$/.test(finalSize) || Number(finalSize) <= 0) {
      throw new ValidationError(`Invalid QR size: ${finalSize}. Size must be a positive integer`);
    }

    const requestBody = {
      MerchantName: merchantName,
      RefNo: refNo,
      Amount: amount,
      TrxCode: trxCode,
      CPI: finalCpi,
      Size: finalSize,
    };

    return authenticatedPost<DynamicQrResponse>(
      this.httpClient,
      this.tokenManager,
      '/mpesa/qrcode/v1/generate',
      requestBody,
      {
        maxRetries: this.config.maxRetries ?? 3,
        idempotent: true,
      },
      requestOptions,
    );
  }

  private validateQrParams(params: DynamicQrRequest): void {
    if (!params.merchantName) {
      throw new ValidationError('merchantName is required');
    }
    if (!params.refNo) {
      throw new ValidationError('refNo is required');
    }
    if (params.amount === undefined || params.amount === null) {
      throw new ValidationError('Amount is required');
    }
    if (!params.trxCode || !VALID_TRX_CODES.includes(params.trxCode)) {
      throw new ValidationError(
        `Invalid trxCode: ${String(params.trxCode)}. Must be one of ${VALID_TRX_CODES.join(', ')}`,
      );
    }
  }
}

export function createQrService(
  httpClient: AxiosInstance,
  tokenManager: TokenManager,
  config: MpesaConfig,
): QrService {
  return new QrService(httpClient, tokenManager, config);
}
