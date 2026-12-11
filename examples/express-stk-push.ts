import express from 'express';
import Mpesa from 'adams-mpesa-sdk';
import 'dotenv/config';

const app = express();
app.use(express.json());

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: (process.env.MPESA_ENVIRONMENT as 'sandbox' | 'production') || 'sandbox',
});

app.post('/api/payment/initiate', async (req, res) => {
  try {
    const { amount, phone, accountReference, description } = req.body as {
      amount?: number;
      phone?: string;
      accountReference?: string;
      description?: string;
    };

    if (!amount || !phone || !accountReference) {
      res.status(400).json({
        success: false,
        message: 'Missing required fields: amount, phone, accountReference',
      });
      return;
    }

    const response = await mpesa.stkPush({
      amount: Number(amount),
      phone,
      accountReference,
      transactionDesc: description || 'Payment',
      callbackUrl: process.env.MPESA_CALLBACK_URL || 'https://yourdomain.com/api/payment/callback',
    });

    res.json({
      success: true,
      message: 'Payment initiated. Check your phone for MPesa prompt.',
      data: {
        checkoutRequestId: response.CheckoutRequestID,
        merchantRequestId: response.MerchantRequestID,
        responseCode: response.ResponseCode,
        responseDescription: response.ResponseDescription,
        customerMessage: response.CustomerMessage,
      },
    });
  } catch (error: unknown) {
    const err = error instanceof Error ? error : new Error(String(error));
    console.error('Payment initiation error:', err);

    res.status(500).json({
      success: false,
      message: err.message || 'Failed to initiate payment',
      error: err.name,
    });
  }
});

app.get('/api/payment/:checkoutRequestId/status', async (req, res) => {
  try {
    const { checkoutRequestId } = req.params;

    const response = await mpesa.stkQuery({
      checkoutRequestId,
    });

    res.json({
      success: true,
      data: {
        resultCode: response.ResultCode,
        resultDescription: response.ResultDesc,
        merchantRequestId: response.MerchantRequestID,
        checkoutRequestId: response.CheckoutRequestID,
      },
    });
  } catch (error: unknown) {
    const err = error instanceof Error ? error : new Error(String(error));
    console.error('Payment query error:', err);

    res.status(500).json({
      success: false,
      message: err.message || 'Failed to query payment status',
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`✅ Express server running on port ${PORT}`);
  console.log(`📱 STK Push endpoint: POST http://localhost:${PORT}/api/payment/initiate`);
  console.log(
    `📊 Query status endpoint: GET http://localhost:${PORT}/api/payment/:checkoutRequestId/status`,
  );
});
