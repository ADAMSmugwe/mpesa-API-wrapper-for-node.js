import express from 'express';
import Mpesa, {
  mpesaCallbackMiddleware,
  c2bCallbackMiddleware,
  MpesaRequest,
} from 'adams-mpesa-sdk';
import 'dotenv/config';

const app = express();

// Required behind a reverse proxy (Nginx, Cloudflare, Render, Railway) so `req.ip`
// reflects the caller's IP address for `allowedIps`.
app.set('trust proxy', 1);
app.use(express.json());

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: (process.env.MPESA_ENVIRONMENT as 'sandbox' | 'production') || 'sandbox',
});

/**
 * Recommended Daraja Callback Protection (Defense-in-Depth):
 * Safaricom Daraja does NOT sign callbacks with HMAC headers.
 * Instead, combine these three real protections:
 * 1. `secretToken`: Register your callback URL with `?token=<random-secret>` (or pass via `x-mpesa-token`).
 * 2. `allowedIps`: Allow-list Safaricom's published callback IP addresses.
 * 3. Server-side confirmation: Call `mpesa.stkQuery()` (or `mpesa.transactionStatus()`) before fulfilling an order.
 *
 * Note: `verifySignature` / `verifyCallbackSignature` are @deprecated and only exist for setups
 * running behind a custom signing proxy that adds an HMAC-SHA256 signature header.
 */
app.post(
  '/api/mpesa/stk-callback',
  mpesaCallbackMiddleware({
    secretToken: process.env.MPESA_CALLBACK_SECRET_TOKEN,
    allowedIps: process.env.MPESA_ALLOWED_IPS
      ? process.env.MPESA_ALLOWED_IPS.split(',').map((ip) => ip.trim())
      : undefined,
  }),
  async (req: MpesaRequest, res) => {
    const mpesaData = req.mpesa;

    if (!mpesaData) {
      res.status(400).json({ ResultCode: 1, ResultDesc: 'No callback data' });
      return;
    }

    if (mpesaData.ResultCode === 0 && mpesaData.CheckoutRequestID) {
      // Confirm payment status directly with Safaricom before fulfilling the order
      try {
        const verification = await mpesa.stkQuery({
          checkoutRequestId: mpesaData.CheckoutRequestID,
        });

        if (verification.ResultCode === '0') {
          console.log('✅ Payment Verified & Confirmed!');
          console.log('CheckoutRequestID:', mpesaData.CheckoutRequestID);
          console.log('MerchantRequestID:', mpesaData.MerchantRequestID);

          if (mpesaData.metadata) {
            console.log('Amount:', mpesaData.metadata.Amount);
            console.log('Receipt Number:', mpesaData.metadata.MpesaReceiptNumber);
            console.log('Phone Number:', mpesaData.metadata.PhoneNumber);
          }
          // Fulfill order in your database here
        }
      } catch (err) {
        console.error('Failed to verify STK status with Daraja:', err);
      }
    } else {
      console.log('❌ Payment Failed');
      console.log('Result Code:', mpesaData.ResultCode);
      console.log('Result Description:', mpesaData.ResultDesc);
    }

    res.json({ ResultCode: 0, ResultDesc: 'Success' });
  },
);

app.post(
  '/api/mpesa/c2b-validation',
  c2bCallbackMiddleware({
    secretToken: process.env.MPESA_CALLBACK_SECRET_TOKEN,
  }),
  (req: MpesaRequest, res) => {
    const { metadata } = req.mpesa!;

    console.log('📥 C2B Validation Request');
    console.log('Amount:', metadata?.TransAmount);
    console.log('Bill Ref Number:', metadata?.BillRefNumber);
    console.log('Phone Number:', metadata?.MSISDN);

    const isValid = true;

    if (isValid) {
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } else {
      res.json({ ResultCode: 'C2B00011', ResultDesc: 'Invalid Account Number' });
    }
  },
);

app.post(
  '/api/mpesa/c2b-confirmation',
  c2bCallbackMiddleware({
    secretToken: process.env.MPESA_CALLBACK_SECRET_TOKEN,
  }),
  async (req: MpesaRequest, res) => {
    const { metadata } = req.mpesa!;
    const transId = String(metadata?.TransID || '');

    if (transId && process.env.MPESA_INITIATOR_NAME && process.env.MPESA_SECURITY_CREDENTIAL) {
      // Optional: double-check C2B transaction via `mpesa.transactionStatus({ transactionId: transId })`
      console.log('Transaction ID to verify:', transId);
    }

    console.log('✅ C2B Payment Confirmed!');
    console.log('Transaction ID:', metadata?.TransID);
    console.log('Amount:', metadata?.TransAmount);
    console.log('Phone Number:', metadata?.MSISDN);
    console.log('Bill Ref Number:', metadata?.BillRefNumber);

    res.json({ ResultCode: 0, ResultDesc: 'Success' });
  },
);

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`✅ Callback server running on port ${PORT}`);
  console.log(`📞 STK Callback: POST http://localhost:${PORT}/api/mpesa/stk-callback`);
  console.log(`✔️  C2B Validation: POST http://localhost:${PORT}/api/mpesa/c2b-validation`);
  console.log(`✅ C2B Confirmation: POST http://localhost:${PORT}/api/mpesa/c2b-confirmation`);
});
