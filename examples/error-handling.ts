import Mpesa, {
  MpesaError,
  MpesaAuthError,
  MpesaResponseError,
  InvalidPhoneNumberError,
  InvalidAmountError,
  ValidationError,
  TimeoutError,
  MaxRetriesExceededError,
} from 'adams-mpesa-sdk';
import 'dotenv/config';

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'sandbox',
  callbackUrl: process.env.MPESA_CALLBACK_URL || 'https://example.com/api/mpesa/callback',
  maxRetries: 3,
  timeout: 30000,
});

async function example1_BasicErrorHandling(): Promise<void> {
  console.log('\n=== Example 1: Basic Error Handling ===\n');

  try {
    await mpesa.stkPush({
      amount: 100,
      phone: 'invalid-phone',
      accountReference: 'TEST123',
      transactionDesc: 'Test Payment',
    });
  } catch (error: unknown) {
    const err = error instanceof Error ? error : new Error(String(error));
    console.error('❌ Error occurred:', err.message);
    console.error('Error type:', err.constructor.name);
  }
}

async function example2_SpecificErrorTypes(): Promise<void> {
  console.log('\n=== Example 2: Handle Specific Error Types ===\n');

  try {
    await mpesa.stkPush({
      amount: -100,
      phone: '254712345678',
      accountReference: 'TEST123',
      transactionDesc: 'Test Payment',
    });
  } catch (error: unknown) {
    if (error instanceof InvalidPhoneNumberError) {
      console.error('❌ Phone number format is invalid');
      console.error('   Please use format: 254XXXXXXXXX');
    } else if (error instanceof InvalidAmountError) {
      console.error('❌ Amount is invalid:', error.message);
    } else if (error instanceof ValidationError) {
      console.error('❌ Validation failed:', error.message);
      console.error('   Please check your input data');
    } else if (error instanceof MpesaAuthError) {
      console.error('❌ Authentication failed');
      console.error('   Please check your API credentials');
    } else if (error instanceof MpesaResponseError) {
      console.error('❌ MPesa API error:', error.message);
      console.error('   Response Code:', error.responseCode);
      console.error('   Status Code:', error.statusCode);
    } else if (error instanceof TimeoutError) {
      console.error('❌ Request timed out');
      console.error('   Please try again');
    } else if (error instanceof MaxRetriesExceededError) {
      console.error('❌ Maximum retry attempts exceeded');
      console.error('   Underlying cause:', error.cause);
    } else if (error instanceof MpesaError) {
      console.error('❌ MPesa SDK Error:', error.message);
      console.error('   Details:', error.details);
    } else {
      console.error('❌ Unknown error:', error);
    }
  }
}

async function example3_RetryLogicDemo(): Promise<void> {
  console.log('\n=== Example 3: Retry Logic Demonstration ===\n');

  console.log('The SDK will automatically retry idempotent requests on 5xx / 429:');
  console.log('- Retry attempts: 3');
  console.log('- Initial delay: 1000ms');
  console.log('- Backoff multiplier: 2x (exponential)');
  console.log('- Max delay: 10000ms\n');
}

async function example4_GracefulErrorHandling(): Promise<void> {
  console.log('\n=== Example 4: Graceful Error Handling in Production ===\n');

  async function processPayment(amount: number, phone: string, reference: string) {
    try {
      const response = await mpesa.stkPush({
        amount,
        phone,
        accountReference: reference,
        transactionDesc: 'Payment',
      });

      return {
        success: true,
        checkoutRequestId: response.CheckoutRequestID,
        message: 'Payment initiated successfully',
      };
    } catch (error: unknown) {
      let userMessage = 'An error occurred. Please try again.';
      let shouldRetry = false;

      if (error instanceof InvalidPhoneNumberError) {
        userMessage = 'Invalid phone number. Please use a valid Kenyan number.';
        shouldRetry = false;
      } else if (error instanceof InvalidAmountError || error instanceof ValidationError) {
        userMessage = 'Invalid payment details. Please check and try again.';
        shouldRetry = false;
      } else if (error instanceof MpesaAuthError) {
        userMessage = 'Payment service temporarily unavailable. Please try again later.';
        shouldRetry = true;
      } else if (error instanceof TimeoutError) {
        userMessage = 'Request timed out. Please try again.';
        shouldRetry = true;
      } else if (error instanceof MaxRetriesExceededError) {
        userMessage = 'Service temporarily unavailable. Please try again in a few minutes.';
        shouldRetry = true;
      } else if (error instanceof MpesaResponseError) {
        if (error.responseCode === '500.001.1001') {
          userMessage = 'Insufficient funds. Please top up and try again.';
        } else if (error.statusCode === 401) {
          userMessage = 'Service configuration error. Please contact support.';
        } else {
          userMessage = `Payment failed: ${error.message}`;
        }

        shouldRetry = false;
      }

      console.error('Error processing payment:', error);

      return {
        success: false,
        message: userMessage,
        shouldRetry,
        error: error instanceof MpesaError ? error.constructor.name : 'UnknownError',
      };
    }
  }

  const result = await processPayment(100, '254712345678', 'ORD-123');
  console.log('Payment result:', result);
}

async function example5_LoggingAndMonitoring(): Promise<void> {
  console.log('\n=== Example 5: Error Logging for Monitoring ===\n');

  function logError(error: unknown, context: Record<string, unknown>): void {
    const err = error instanceof Error ? error : new Error(String(error));
    const errorLog: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      errorType: err.constructor.name,
      message: err.message,
      context,
    };

    if (error instanceof MpesaError) {
      errorLog.statusCode = error.statusCode;
      errorLog.details = error.details;
    }

    if (error instanceof MpesaResponseError) {
      errorLog.responseCode = error.responseCode;
    }

    console.log('📝 Error Log:', JSON.stringify(errorLog, null, 2));
  }

  try {
    await mpesa.stkPush({
      amount: 100,
      phone: 'invalid',
      accountReference: 'TEST',
      transactionDesc: 'Test',
    });
  } catch (error: unknown) {
    logError(error, {
      operation: 'stkPush',
      userId: 'user123',
      orderId: 'ORD-456',
    });
  }
}

async function runAllExamples(): Promise<void> {
  await example1_BasicErrorHandling();
  await example2_SpecificErrorTypes();
  await example3_RetryLogicDemo();
  await example4_GracefulErrorHandling();
  await example5_LoggingAndMonitoring();

  console.log('\n✅ All error handling examples completed!\n');
}

runAllExamples().catch(console.error);
