# adams-mpesa-sdk

![npm version](https://img.shields.io/npm/v/adams-mpesa-sdk.svg)
![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.3+-blue.svg)

A production-ready, type-safe Node.js client for the Safaricom M-Pesa Daraja API. Supports dual CommonJS and ESM modules, OAuth2 token lifecycle management with pluggable storage adapters, safe exponential-backoff retries, RSA security credential encryption, hardened Express callback middleware, and an interactive CLI (`mpesa-cli`).

[Quick Start](#quick-start) • [Buy Goods & Till Numbers](#buy-goods--till-numbers) • [Token Storage](#token-storage) • [RSA Security Credentials](#rsa-security-credentials) • [Callback Handling](#callback-handling) • [Error Handling](#error-handling) • [Configuration](#configuration) • [CLI](#cli-mpesa-cli)

---

## Requirements & Installation

- **Node.js**: `>= 18.0.0`

```bash
npm install adams-mpesa-sdk
```

### Optional Peer Dependencies

Only install these if you use the corresponding optional integrations:

- `express` (`>= 4.0.0`): Required when mounting `mpesaCallbackMiddleware` or `c2bCallbackMiddleware`.
- `bullmq` (`>= 5.0.0`) & `ioredis` (`>= 5.0.0`): Required only if using `src/queue/webhook-queue.ts` or `RedisTokenStorage`.

---

## Quick Start

### Dual CJS / ESM Initialization

**ESM / TypeScript:**
```typescript
import Mpesa from 'adams-mpesa-sdk';

const mpesa = new Mpesa({
  cKey: process.env.MPESA_CONSUMER_KEY!,
  cSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  env: 'sandbox', // 'sandbox' | 'production'
  callbackUrl: 'https://api.example.com/hooks/mpesa',
});
```

**CommonJS:**
```javascript
const { Mpesa } = require('adams-mpesa-sdk');

const mpesa = new Mpesa({
  cKey: process.env.MPESA_CONSUMER_KEY,
  cSecret: process.env.MPESA_CONSUMER_SECRET,
  shortcode: process.env.MPESA_SHORTCODE,
  passkey: process.env.MPESA_PASSKEY,
  env: 'sandbox',
});
```

### STK Push (Lipa Na M-Pesa Online)

```typescript
const response = await mpesa.stkPush({
  amount: 100,
  phone: '0712345678', // Normalizes 07x, 01x, 7x, 1x, 254x, +254x -> 254712345678
  accountReference: 'REF-001',
  transactionDesc: 'Order Payment',
  callbackUrl: 'https://api.example.com/hooks/mpesa',
});

console.log(response.CheckoutRequestID);
```

### Buy Goods & Till Numbers

By default, `stkPush` uses `CustomerPayBillOnline` with `partyB` defaulting to `config.shortcode`. For Till Numbers (Buy Goods), set `transactionType` and `partyB`:

```typescript
const response = await mpesa.stkPush({
  amount: 250,
  phone: '0112345678',
  accountReference: 'TILL-ORDER-42',
  transactionType: 'CustomerBuyGoodsOnline',
  partyB: '123456',
  callbackUrl: 'https://api.example.com/hooks/mpesa',
});
```

### C2B Registration (v2 Default)

`c2bRegister` defaults to `/mpesa/c2b/v2/registerurl` (or pass `apiVersion: 'v1'` if needed):

```typescript
await mpesa.c2bRegister({
  validationUrl: 'https://api.example.com/mpesa/validation',
  confirmationUrl: 'https://api.example.com/mpesa/confirmation',
  responseType: 'Completed',
});
```

---

## Token Storage

Tokens are cached in memory by default (`MemoryTokenStorage`) and refreshed 60 seconds prior to expiry (with safe clamping for short TTLs). You can plug in `FileTokenStorage` (writes with `0600` permissions), `RedisTokenStorage` (compatible with both `ioredis` and `node-redis` v4+), `MongoDBTokenStorage`, or any custom `TokenStorage` implementation:

```typescript
import Mpesa, { FileTokenStorage, RedisTokenStorage } from 'adams-mpesa-sdk';

const mpesaWithFile = new Mpesa({
  cKey: process.env.MPESA_CONSUMER_KEY!,
  cSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  env: 'production',
  tokenStorage: new FileTokenStorage('.mpesa-token.json'),
});

// Or distributed Redis storage:
// tokenStorage: new RedisTokenStorage(redisClient, { keyPrefix: 'mpesa:prod' })
```

---

## RSA Security Credentials

For B2C and Transaction Status requests, encrypt the initiator password with Safaricom's X.509 PEM public key certificate using `RSA_PKCS1_PADDING`:

```typescript
import fs from 'fs';
import Mpesa, { generateSecurityCredential } from 'adams-mpesa-sdk';

const publicKeyCert = fs.readFileSync('./certs/ProductionCertificate.cer', 'utf-8');
const securityCredential = generateSecurityCredential(
  process.env.MPESA_INITIATOR_PASSWORD!,
  publicKeyCert,
);

const mpesa = new Mpesa({
  cKey: process.env.MPESA_CONSUMER_KEY!,
  cSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  env: 'production',
  initiatorName: process.env.MPESA_INITIATOR_NAME!,
  securityCredential,
  resultUrl: 'https://api.example.com/mpesa/result',
  timeoutUrl: 'https://api.example.com/mpesa/timeout',
});
```

---

## Callback Handling

The SDK includes Express middleware for STK Push (`mpesaCallbackMiddleware`) and C2B (`c2bCallbackMiddleware`) callbacks with optional IP allowlisting, shared secret token verification, and constant-time HMAC-SHA256 signature verification (preferring `req.rawBody` over `JSON.stringify(req.body)`).

```typescript
import express from 'express';
import { mpesaCallbackMiddleware, MpesaRequest } from 'adams-mpesa-sdk';

const app = express();

// Capture rawBody for exact HMAC verification
app.use(
  express.json({
    verify: (req: MpesaRequest, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.post(
  '/hooks/mpesa',
  mpesaCallbackMiddleware({
    verifySignature: true,
    secretKey: process.env.MPESA_WEBHOOK_SECRET!,
    allowedIps: ['196.201.214.200'],
    secretToken: process.env.MPESA_CALLBACK_TOKEN,
  }),
  (req: MpesaRequest, res) => {
    const { mpesa } = req;

    if (mpesa?.ResultCode === 0) {
      const { Amount, MpesaReceiptNumber, PhoneNumber } = mpesa.metadata ?? {};
      console.log({ Amount, MpesaReceiptNumber, PhoneNumber });
    }

    res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  },
);
```

---

## Error Handling

The library exports granular custom error classes (`MpesaAuthError`, `MpesaResponseError`, `MpesaNetworkError`, `TimeoutError`, `MaxRetriesExceededError`, `ValidationError`, `InvalidPhoneNumberError`, `InvalidAmountError`, `InvalidUrlError`, `MissingConfigError`, `InvalidEnvironmentError`).

```typescript
import {
  MpesaAuthError,
  InvalidPhoneNumberError,
  InvalidAmountError,
  MpesaResponseError,
} from 'adams-mpesa-sdk';

try {
  await mpesa.stkPush({
    amount: 100,
    phone: '0712345678',
    accountReference: 'INV-001',
  });
} catch (error) {
  if (error instanceof MpesaAuthError) {
    // Invalid Consumer Key/Secret or Daraja OAuth failure
  } else if (error instanceof InvalidPhoneNumberError || error instanceof InvalidAmountError) {
    // Input validation failed before any HTTP call
  } else if (error instanceof MpesaResponseError) {
    // API returned a non-2xx status
    console.error(error.message, error.responseCode, error.statusCode);
  }
}
```

---

## Configuration

| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `cKey` | `string` | Required | Daraja Consumer Key. |
| `cSecret` | `string` | Required | Daraja Consumer Secret. |
| `shortcode` | `string` | Required | Business Shortcode (5–7 digits). |
| `passkey` | `string` | Required | Lipa Na M-Pesa Online Passkey. |
| `env` | `'sandbox' \| 'production'` | Required | Safaricom Daraja environment. |
| `maxRetries` | `number` | `3` | Retries for 5xx/429 responses (and idempotent network timeouts). Supports `0`. |
| `timeout` | `number` | `30000` | Request timeout in milliseconds. |
| `autoRefreshToken` | `boolean` | `true` | Automatically refreshes token before/upon expiration. |
| `tokenStorage` | `TokenStorage` | `MemoryTokenStorage` | Custom or built-in token persistence adapter. |
| `callbackUrl` | `string` | `undefined` | Default HTTPS callback URL for STK Push requests. |
| `resultUrl` | `string` | `undefined` | Default HTTPS result URL for B2C and Transaction Status requests. |
| `timeoutUrl` | `string` | `undefined` | Default HTTPS timeout URL for B2C and Transaction Status requests. |
| `initiatorName` | `string` | `undefined` | Daraja API initiator username (for B2C / Transaction Status). |
| `securityCredential` | `string` | `undefined` | RSA-encrypted initiator password from `generateSecurityCredential`. |

---

## CLI (`mpesa-cli`)

```bash
npx mpesa-cli --help
npx mpesa-cli config
npx mpesa-cli token
npx mpesa-cli stk-push -p 254708374149 -a 10 -r INV-001
```

---

## Testing

Run the unit test suite and coverage report:
```bash
npm test
npm run test:coverage
```

For live sandbox testing:
1. Copy `.env.example` to `.env`
2. Provide your Daraja sandbox credentials (and optionally `MPESA_TEST_PHONE`)
3. Run `npm run test:live`

---

**Author**: [Adams Mugwe](https://github.com/ADAMSmugwe)  
**License**: MIT
