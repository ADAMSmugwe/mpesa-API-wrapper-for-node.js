/**
 * MPesa Integration with Next.js 14+ (App Router)
 *
 * Installation:
 * npm install adams-mpesa-sdk
 *
 * File structure:
 * app/
 *   api/
 *     mpesa/
 *       stk-push/
 *         route.ts (initiate payment)
 *       stk-query/
 *         [id]/route.ts (query payment status)
 *       callback/
 *         route.ts (handle MPesa callback)
 */

import { NextRequest, NextResponse } from 'next/server';
import Mpesa, { MpesaCallback } from 'adams-mpesa-sdk';

function getMpesaInstance(): Mpesa {
  return new Mpesa({
    consumerKey: process.env.MPESA_CONSUMER_KEY!,
    consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
    shortcode: process.env.MPESA_SHORTCODE!,
    passkey: process.env.MPESA_PASSKEY!,
    environment: (process.env.MPESA_ENVIRONMENT as 'sandbox' | 'production') || 'sandbox',
  });
}

/**
 * API Route: /api/mpesa/stk-push
 * Method: POST
 * Initiates STK Push payment
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      amount?: number | string;
      phone?: string;
      accountReference?: string;
      description?: string;
    };
    const { amount, phone, accountReference, description } = body;

    if (!amount || !phone || !accountReference) {
      return NextResponse.json(
        {
          success: false,
          message: 'Missing required fields: amount, phone, accountReference',
        },
        { status: 400 },
      );
    }

    const mpesa = getMpesaInstance();

    const response = await mpesa.stkPush({
      amount: parseInt(String(amount), 10),
      phone,
      accountReference,
      transactionDesc: description || 'Payment',
      callbackUrl: `${process.env.NEXT_PUBLIC_APP_URL}/api/mpesa/callback?token=${process.env.MPESA_CALLBACK_SECRET_TOKEN}`,
    });

    return NextResponse.json({
      success: true,
      message: 'STK Push initiated successfully',
      data: {
        checkoutRequestId: response.CheckoutRequestID,
        merchantRequestId: response.MerchantRequestID,
        responseCode: response.ResponseCode,
        customerMessage: response.CustomerMessage,
      },
    });
  } catch (error: unknown) {
    console.error('STK Push error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to initiate payment',
      },
      { status: 500 },
    );
  }
}

/**
 * API Route: /api/mpesa/stk-query/[id]
 * Method: GET
 * Queries payment status
 */
export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const checkoutRequestId = params.id;

    const mpesa = getMpesaInstance();

    const response = await mpesa.stkQuery({
      checkoutRequestId,
    });

    return NextResponse.json({
      success: true,
      data: {
        resultCode: response.ResultCode,
        resultDescription: response.ResultDesc,
        merchantRequestId: response.MerchantRequestID,
        checkoutRequestId: response.CheckoutRequestID,
      },
    });
  } catch (error: unknown) {
    console.error('STK Query error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to query payment status',
      },
      { status: 500 },
    );
  }
}

/**
 * API Route: /api/mpesa/callback
 * Method: POST
 * Handles MPesa callback
 */
export async function handleCallback(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<MpesaCallback>;
    const callbackBody = body.Body;

    if (!callbackBody) {
      return NextResponse.json(
        { ResultCode: 1, ResultDesc: 'Invalid callback structure' },
        { status: 400 },
      );
    }

    const { stkCallback } = callbackBody;

    if (stkCallback && stkCallback.ResultCode === 0) {
      const metadata = stkCallback.CallbackMetadata?.Item || [];
      const amount = metadata.find((item) => item.Name === 'Amount')?.Value;
      const mpesaReceiptNumber = metadata.find((item) => item.Name === 'MpesaReceiptNumber')?.Value;
      const phoneNumber = metadata.find((item) => item.Name === 'PhoneNumber')?.Value;

      console.log('✅ Payment successful:', {
        amount,
        receipt: mpesaReceiptNumber,
        phone: phoneNumber,
        checkoutRequestId: stkCallback.CheckoutRequestID,
      });
    } else {
      console.log('❌ Payment failed:', stkCallback?.ResultDesc);
    }

    return NextResponse.json({
      ResultCode: 0,
      ResultDesc: 'Success',
    });
  } catch (error: unknown) {
    console.error('Callback error:', error);
    return NextResponse.json(
      { ResultCode: 1, ResultDesc: 'Internal server error' },
      { status: 500 },
    );
  }
}
