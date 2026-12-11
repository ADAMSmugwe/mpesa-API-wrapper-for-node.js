/**
 * MPesa Module for NestJS
 *
 * Installation:
 * npm install adams-mpesa-sdk @nestjs/config
 *
 * Usage:
 * 1. Import MpesaModule in your app.module.ts
 * 2. Inject MpesaService in your controllers/services
 * 3. Use the service methods to interact with MPesa API
 */

import { Module, Injectable, Controller, Post, Get, Body, Param } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Mpesa, {
  B2CRequest,
  C2BRegisterRequest,
  MpesaCallback,
  StkPushRequest,
  StkQueryRequest,
} from 'adams-mpesa-sdk';

/**
 * MPesa Service
 * Wraps the Adams MPesa SDK for use in NestJS applications
 */
@Injectable()
export class MpesaService {
  private mpesa: Mpesa;

  constructor(private configService: ConfigService) {
    this.mpesa = new Mpesa({
      consumerKey: this.configService.get<string>('MPESA_CONSUMER_KEY')!,
      consumerSecret: this.configService.get<string>('MPESA_CONSUMER_SECRET')!,
      shortcode: this.configService.get<string>('MPESA_SHORTCODE')!,
      passkey: this.configService.get<string>('MPESA_PASSKEY')!,
      environment:
        this.configService.get<'sandbox' | 'production'>('MPESA_ENVIRONMENT') || 'sandbox',
      callbackUrl: this.configService.get<string>('MPESA_CALLBACK_URL'),
    });
  }

  async initiateSTKPush(request: StkPushRequest) {
    return await this.mpesa.stkPush(request);
  }

  async querySTKPush(request: StkQueryRequest) {
    return await this.mpesa.stkQuery(request);
  }

  async sendB2C(params: B2CRequest) {
    return await this.mpesa.b2c(params);
  }

  async registerC2BUrls(params: C2BRegisterRequest) {
    return await this.mpesa.c2bRegister(params);
  }

  async getAccessToken() {
    return await this.mpesa.getAccessToken();
  }
}

/**
 * MPesa Controller
 * RESTful API endpoints for MPesa operations
 */
@Controller('mpesa')
export class MpesaController {
  constructor(private readonly mpesaService: MpesaService) {}

  @Post('stk-push')
  async initiatePayment(
    @Body()
    body: {
      amount: number;
      phone: string;
      accountReference: string;
      description?: string;
    },
  ) {
    try {
      const response = await this.mpesaService.initiateSTKPush({
        amount: body.amount,
        phone: body.phone,
        accountReference: body.accountReference,
        transactionDesc: body.description || 'Payment',
      });

      return {
        success: true,
        message: 'STK Push initiated successfully',
        data: response,
      };
    } catch (error: unknown) {
      return {
        success: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  @Get('stk-query/:checkoutRequestId')
  async queryPayment(@Param('checkoutRequestId') checkoutRequestId: string) {
    try {
      const response = await this.mpesaService.querySTKPush({
        checkoutRequestId,
      });

      return {
        success: true,
        data: response,
      };
    } catch (error: unknown) {
      return {
        success: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  @Post('callback/stk')
  async handleSTKCallback(@Body() body: MpesaCallback) {
    const { stkCallback } = body.Body;

    if (stkCallback?.ResultCode === 0) {
      // Confirm with `this.mpesaService.querySTKPush` before fulfilling orders
      console.log('Payment successful:', stkCallback);
    } else {
      console.log('Payment failed:', stkCallback?.ResultDesc);
    }

    return {
      ResultCode: 0,
      ResultDesc: 'Success',
    };
  }

  @Post('callback/c2b-validation')
  async handleC2BValidation(@Body() body: Record<string, unknown>) {
    console.log('C2B Validation:', body);

    const isValid = true;

    if (isValid) {
      return {
        ResultCode: 0,
        ResultDesc: 'Accepted',
      };
    } else {
      return {
        ResultCode: 'C2B00011',
        ResultDesc: 'Invalid Account Number',
      };
    }
  }

  @Post('callback/c2b-confirmation')
  async handleC2BConfirmation(@Body() body: Record<string, unknown>) {
    console.log('C2B Confirmation:', body);

    return {
      ResultCode: 0,
      ResultDesc: 'Success',
    };
  }
}

/**
 * MPesa Module
 * Import this in your app.module.ts
 */
@Module({
  imports: [],
  controllers: [MpesaController],
  providers: [MpesaService],
  exports: [MpesaService],
})
export class MpesaModule {}
