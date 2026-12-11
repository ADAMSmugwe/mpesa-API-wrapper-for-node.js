# Quick Start Guide - Adams MPesa SDK

This guide will help you get started with the Adams MPesa SDK in just a few minutes.

## Prerequisites

- Node.js 18 or higher
- NPM or Yarn
- Safaricom Developer Account ([Sign up here](https://developer.safaricom.co.ke))

## Step 1: Get Your Credentials

1. Go to [Safaricom Developer Portal](https://developer.safaricom.co.ke)
2. Create a new app or use an existing one
3. Note down your:
   - Consumer Key
   - Consumer Secret
   - Shortcode (Business Number)
   - Passkey (for STK Push)

## Step 2: Installation

```bash
npm install adams-mpesa-sdk
```

## Step 3: Basic Setup

Create a `.env` file in your project root:

```env
MPESA_CONSUMER_KEY=your_consumer_key_here
MPESA_CONSUMER_SECRET=your_consumer_secret_here
MPESA_SHORTCODE=174379
MPESA_PASSKEY=your_passkey_here
MPESA_ENVIRONMENT=sandbox
MPESA_CALLBACK_URL=https://yourdomain.com/api/mpesa/callback
MPESA_CALLBACK_SECRET_TOKEN=your_random_callback_secret_token
```

## Step 4: Your First Payment

Create a file `mpesa-test.js`:

```javascript
const { Mpesa } = require('adams-mpesa-sdk');
require('dotenv').config();

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET,
  shortcode: process.env.MPESA_SHORTCODE,
  passkey: process.env.MPESA_PASSKEY,
  environment: process.env.MPESA_ENVIRONMENT || 'sandbox',
  callbackUrl: process.env.MPESA_CALLBACK_URL,
});

async function testPayment() {
  try {
    const response = await mpesa.stkPush({
      amount: 1,
      phone: '254708374149', // Replace with your phone number
      accountReference: 'Test Payment',
      transactionDesc: 'Testing MPesa SDK',
      callbackUrl: 'https://yourdomain.com/api/mpesa/callback', // Required unless set on MpesaConfig
    });

    console.log('Success! Check your phone for the payment prompt.');
    console.log('Response:', response);
  } catch (error) {
    console.error('Error:', error.message);
  }
}

testPayment();
```

Run it:

```bash
node mpesa-test.js
```

## Step 5: Handle the Callback (Optional)

Create a protected callback endpoint using `mpesaCallbackMiddleware` (`secretToken` + `allowedIps`) and confirm payment status with `mpesa.stkQuery()` before fulfilling an order:

```javascript
const express = require('express');
const { Mpesa, mpesaCallbackMiddleware } = require('adams-mpesa-sdk');

const app = express();
app.set('trust proxy', 1);
app.use(express.json());

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET,
  shortcode: process.env.MPESA_SHORTCODE,
  passkey: process.env.MPESA_PASSKEY,
  environment: process.env.MPESA_ENVIRONMENT || 'sandbox',
});

app.post(
  '/api/mpesa/callback',
  mpesaCallbackMiddleware({
    secretToken: process.env.MPESA_CALLBACK_SECRET_TOKEN,
  }),
  async (req, res) => {
    const callback = req.mpesa;

    if (callback && callback.ResultCode === 0 && callback.CheckoutRequestID) {
      const status = await mpesa.stkQuery({
        checkoutRequestId: callback.CheckoutRequestID,
      });

      if (status.ResultCode === '0') {
        console.log('✅ Payment verified & successful!', callback.CheckoutRequestID);
        // Update your database, send confirmation email, etc.
      }
    } else if (callback) {
      console.log('❌ Payment failed:', callback.ResultDesc);
    }

    res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  },
);

app.listen(3000, () => {
  console.log('Server running on http://localhost:3000');
});
```

## TypeScript Usage

For TypeScript projects:

```typescript
import Mpesa, { StkPushRequest, StkPushResponse } from 'adams-mpesa-sdk';

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'sandbox',
  callbackUrl: process.env.MPESA_CALLBACK_URL!,
});

async function initiatePayment(): Promise<StkPushResponse> {
  const request: StkPushRequest = {
    amount: 100,
    phone: '254712345678',
    accountReference: 'Invoice #123',
  };

  return await mpesa.stkPush(request);
}
```

## Testing in Sandbox

1. Use your Safaricom sandbox credentials from the developer portal
2. Use the sandbox test numbers provided by Safaricom (e.g. `254708374149`)
3. Sandbox paybill shortcode: `174379`
4. Amounts must be positive whole integers (`>= 1`)

## Common First-Time Issues

### Issue 1: "Invalid Access Token"
**Solution:** Check your `consumerKey` and `consumerSecret` are correct.

### Issue 2: "The service request has not been accepted"
**Solution:** Ensure your shortcode is registered for STK Push on the developer portal.

### Issue 3: Phone number error
**Solution:** Use Kenyan mobile formats (`07XXXXXXXX`, `01XXXXXXXX`, `2547XXXXXXXX`, `+2547XXXXXXXX`).

### Issue 4: Callback not receiving data
**Solution:** For local development, use ngrok or similar to expose your localhost over HTTPS:
```bash
npx ngrok http 3000
```

## Next Steps

- Read the full [README.md](README.md) for all features
- Browse runnable examples in [examples/](examples/README.md)
- Learn about [Error Handling](README.md#error-handling) and [Callback Handling](README.md#callback-handling)

## Need Help?

- 📖 [Full Documentation](README.md)
- 🐛 [Report Issues](https://github.com/ADAMSmugwe/mpesa-API-wrapper-for-node.js/issues)
- 💬 [Safaricom API Docs](https://developer.safaricom.co.ke/Documentation)
