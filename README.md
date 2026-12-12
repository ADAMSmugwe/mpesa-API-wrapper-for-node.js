# daraja-ts

![npm version](https://img.shields.io/npm/v/daraja-ts.svg)
![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.3+-blue.svg)

A production-ready, type-safe Node.js client for the Safaricom M-Pesa Daraja API. Supports dual CommonJS and ESM modules, OAuth2 token lifecycle management with pluggable storage adapters, safe exponential-backoff retries, RSA security credential encryption, hardened Express callback middleware, and an interactive CLI (`mpesa-cli`).

[Quick Start](#quick-start) • [Supported & Roadmap Daraja APIs](#supported--roadmap-daraja-apis) • [Observability & Telemetry Hooks](#observability--telemetry-hooks) • [Framework-Agnostic Callback Parsers & ResultCodes](#framework-agnostic-callback-parsers--resultcodes) • [Multi-Tenant Usage (MpesaClientPool)](#multi-tenant-usage-mpesaclientpool) • [Configuration](#configuration) • [CLI](#cli-daraja--mpesa-cli)

---

## Requirements & Installation

- **Node.js**: `>= 18.0.0`

```bash
npm install daraja-ts
```

### Optional Peer Dependencies

Only install these if you use the corresponding optional integrations:

- `express` (`>= 4.0.0`): Required when mounting `mpesaCallbackMiddleware` or `c2bCallbackMiddleware`.
- `bullmq` (`>= 5.0.0`) & `ioredis` (`>= 5.0.0`): Required only if using `src/queue/webhook-queue.ts` or `RedisTokenStorage`.

---

## Supported & Roadmap Daraja APIs

| Daraja API / Feature | Status | SDK Method / Export |
| :--- | :--- | :--- |
| OAuth2 Token Generation & Caching | ✅ Supported | `getAccessToken()`, `refreshAccessToken()`, `clearTokenCache()`, `getTokenExpiry()` |
| Lipa Na M-Pesa Online (STK Push) | ✅ Supported | `stkPush()` (PayBill & Buy Goods Till Numbers) |
| STK Push Status Query | ✅ Supported | `stkQuery()` |
| C2B Register URLs (v2 default / v1) | ✅ Supported | `c2bRegister()` |
| C2B Simulate Payment (Sandbox) | ✅ Supported | `c2bSimulate()` |
| B2C Payment Request | ✅ Supported | `b2c()` |
| Transaction Status Query | ✅ Supported | `transactionStatus()` |
| Express Callback Middleware | ✅ Supported | `mpesaCallbackMiddleware()`, `c2bCallbackMiddleware()` |
| RSA Security Credential Encryption | ✅ Supported | `generateSecurityCredential(initiatorPassword, publicKeyCert)` |
| CLI Tool | ✅ Supported | `mpesa-cli` |
| BullMQ Webhook Queue (Optional) | ✅ Supported | `MpesaWebhookQueue`, `mpesaQueueMiddleware()` |
| Account Balance Query | ✅ Supported | `accountBalance()` |
| Transaction Reversal | ✅ Supported | `reverseTransaction()` |
| Business to Business (B2B) | ✅ Supported | `b2b()` |
| Dynamic QR Code | ✅ Supported | `generateQr()` |

---

## Quick Start

### Dual CJS / ESM Initialization

**ESM / TypeScript:**
```typescript
import Mpesa from 'daraja-ts';

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'sandbox', // 'sandbox' | 'production'
  callbackUrl: 'https://api.example.com/hooks/mpesa',
});
```

**CommonJS:**
```javascript
const { Mpesa } = require('daraja-ts');

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET,
  shortcode: process.env.MPESA_SHORTCODE,
  passkey: process.env.MPESA_PASSKEY,
  environment: 'sandbox',
});
```

> **Backward Compatibility:** Deprecated v2.0.0 config aliases `cKey`, `cSecret`, and `env` are still accepted, though `consumerKey`, `consumerSecret`, and `environment` take precedence and are recommended for all new code.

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

### Account Balance, Reversal, B2B & Dynamic QR

```typescript
// Account Balance Query
await mpesa.accountBalance({
  remarks: 'Daily reconciliation',
});

// Transaction Reversal (non-idempotent — never auto-retried on timeouts)
await mpesa.reverseTransaction({
  transactionId: 'OEI2AK4Q16',
  amount: 500,
  remarks: 'Refund customer',
});

// Business to Business (B2B) Transfer
await mpesa.b2b({
  amount: 2500,
  partyB: '600111',
  accountReference: 'INV-2026',
  commandId: 'BusinessPayBill',
});

// Dynamic QR Code
const qr = await mpesa.generateQr({
  merchantName: 'Acme Store',
  refNo: 'INV-100',
  amount: 350,
  trxCode: 'PB',
});
console.log(qr.QRCode);
```

---

## Token Storage

Tokens are cached in memory by default (`MemoryTokenStorage`) and refreshed 60 seconds prior to expiry (with safe clamping for short TTLs). You can plug in `FileTokenStorage` (writes with `0600` permissions), `RedisTokenStorage` (compatible with both `ioredis` and `node-redis` v4+), `MongoDBTokenStorage`, or any custom `TokenStorage` implementation:

```typescript
import Mpesa, { FileTokenStorage, RedisTokenStorage } from 'daraja-ts';

const mpesaWithFile = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'production',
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
import Mpesa, { generateSecurityCredential } from 'daraja-ts';

const publicKeyCert = fs.readFileSync('./certs/ProductionCertificate.cer', 'utf-8');
const securityCredential = generateSecurityCredential(
  process.env.MPESA_INITIATOR_PASSWORD!,
  publicKeyCert,
);

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'production',
  initiatorName: process.env.MPESA_INITIATOR_NAME!,
  securityCredential,
  resultUrl: 'https://api.example.com/mpesa/result',
  timeoutUrl: 'https://api.example.com/mpesa/timeout',
});
```

---

## Callback Handling

Safaricom Daraja **does not sign webhook callbacks with HMAC headers**. To protect your callback endpoints in production, combine these **three real Daraja protections**:

1. **`secretToken`:** Embed a high-entropy random token in the callback URL registered with Daraja (e.g. `https://api.example.com/hooks/mpesa?token=<secret>` or via `x-mpesa-token`) and validate it in constant time.
2. **`allowedIps`:** Allow-list Safaricom's published callback IP addresses (ensure `app.set('trust proxy', 1)` is configured when running behind Nginx, Cloudflare, or a load balancer).
3. **Server-side verification:** Before fulfilling any order, confirm the payment directly with Daraja using `mpesa.stkQuery()` or `mpesa.transactionStatus()` rather than trusting the webhook body alone.

```typescript
import express from 'express';
import Mpesa, { mpesaCallbackMiddleware, MpesaRequest } from 'daraja-ts';

const app = express();
app.set('trust proxy', 1);
app.use(express.json());

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'production',
});

app.post(
  '/hooks/mpesa',
  mpesaCallbackMiddleware({
    secretToken: process.env.MPESA_CALLBACK_SECRET_TOKEN,
    allowedIps: ['196.201.214.200'],
  }),
  async (req: MpesaRequest, res) => {
    const callback = req.mpesa;

    if (callback?.ResultCode === 0 && callback.CheckoutRequestID) {
      // Confirm transaction status directly with Daraja before fulfilling the order
      const status = await mpesa.stkQuery({
        checkoutRequestId: callback.CheckoutRequestID,
      });

      if (status.ResultCode === '0') {
        const { Amount, MpesaReceiptNumber, PhoneNumber } = callback.metadata ?? {};
        console.log({ Amount, MpesaReceiptNumber, PhoneNumber });
      }
    }

    res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  },
);
```

> **Note (`@deprecated` HMAC options):** `verifySignature`, `secretKey`, `signatureHeader`, and `verifyCallbackSignature()` are marked `@deprecated` because Daraja does not emit HMAC headers. Only enable `verifySignature` if your app sits behind a custom signing proxy that injects an `HMAC-SHA256` (base64) header.

---

## Observability & Telemetry Hooks

Attach a structured `logger` (`MpesaLogger`) and/or `hooks` (`MpesaHooks`) to `MpesaConfig`. All logged payloads are automatically redacted via `sanitizeForLogging`, and exceptions inside user hooks or loggers never abort payment calls. Every request carries an auto-generated UUID correlation ID (`X-Request-ID`) or a custom `requestId` passed via `RequestOptions`.

```typescript
import Mpesa from 'daraja-ts';

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'production',
  logger: {
    info: (msg, meta) => console.log(msg, meta),
    warn: (msg, meta) => console.warn(msg, meta),
    error: (msg, meta) => console.error(msg, meta),
  },
  hooks: {
    onRequest: ({ requestId, endpoint, attempt }) =>
      metrics.increment('daraja.request', { endpoint, attempt, requestId }),
    onResponse: ({ endpoint, statusCode, durationMs }) =>
      metrics.timing('daraja.latency', durationMs, { endpoint, statusCode }),
    onError: ({ endpoint, statusCode, requestId }) =>
      metrics.increment('daraja.error', { endpoint, statusCode, requestId }),
    onRetry: ({ endpoint, attempt, delayMs }) =>
      metrics.increment('daraja.retry', { endpoint, attempt, delayMs }),
    onTokenRefresh: ({ environment, expiresInSeconds, durationMs }) =>
      metrics.timing('daraja.oauth_refresh', durationMs, { environment, expiresInSeconds }),
  },
});

await mpesa.stkPush(
  {
    amount: 100,
    phone: '0712345678',
    accountReference: 'ORD-42',
    callbackUrl: 'https://api.example.com/hooks/mpesa',
  },
  { requestId: 'ord-42-attempt-1', timeout: 15000 },
);
```

---

## Framework-Agnostic Callback Parsers & ResultCodes

Use `verifyCallbackRequest`, `parseStkCallback`, `parseC2bCallback`, `parseDarajaResultCallback` (`parseB2cResult`, `parseB2bResult`, `parseReversalResult`, `parseAccountBalanceResult`, `parseTransactionStatusResult`), `parseQueueTimeoutCallback`, and `DARAJA_RESULT_CODES` helpers (`describeResultCode`, `isSuccessResult`, `isUserCancelledResult`, `isRetryableResult`) in **Next.js App Router**, **Fastify**, **Hono**, **NestJS**, or **AWS Lambda** without Express:

```typescript
// Next.js App Router: app/api/mpesa/callback/route.ts
import { NextRequest, NextResponse } from 'next/server';
import {
  verifyCallbackRequest,
  parseStkCallback,
  describeResultCode,
} from 'daraja-ts';

export async function POST(request: NextRequest) {
  const body = await request.json();
  const check = verifyCallbackRequest(
    {
      headers: Object.fromEntries(request.headers.entries()),
      query: Object.fromEntries(request.nextUrl.searchParams.entries()),
      body,
    },
    { secretToken: process.env.MPESA_CALLBACK_SECRET_TOKEN },
  );

  if (!check.valid) {
    return NextResponse.json({ ResultCode: 1, ResultDesc: check.reason }, { status: check.statusCode });
  }

  const parsed = parseStkCallback(body);
  if (parsed.isSuccess) {
    console.log('Paid:', parsed.amount, parsed.mpesaReceiptNumber);
  } else {
    console.log('Failed:', describeResultCode(parsed.resultCode));
  }

  return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
}
```

---

## Multi-Tenant Usage (`MpesaClientPool`)

Manage multiple merchant shortcodes/credentials with shared `RedisTokenStorage`, `MongoDBTokenStorage`, `MemoryTokenStorage`, or `FileTokenStorage`. Built-in storage adapters are automatically scoped with `environment:${sha256(consumerKey).slice(0, 16)}` so tenants never overwrite each other's OAuth tokens and plaintext consumer keys never appear in storage keys.

```typescript
import Redis from 'ioredis';
import { MpesaClientPool, RedisTokenStorage } from 'daraja-ts';

const pool = new MpesaClientPool({
  tokenStorage: new RedisTokenStorage(new Redis(process.env.REDIS_URL!)),
});

pool.register('merchant-a', {
  consumerKey: process.env.MERCHANT_A_KEY!,
  consumerSecret: process.env.MERCHANT_A_SECRET!,
  shortcode: '600111',
  passkey: process.env.MERCHANT_A_PASSKEY!,
  environment: 'production',
});

pool.register('merchant-b', {
  consumerKey: process.env.MERCHANT_B_KEY!,
  consumerSecret: process.env.MERCHANT_B_SECRET!,
  shortcode: '600222',
  passkey: process.env.MERCHANT_B_PASSKEY!,
  environment: 'production',
});

const client = pool.get('merchant-a');
await client.stkPush({
  amount: 500,
  phone: '0712345678',
  accountReference: 'INV-99',
  callbackUrl: 'https://api.example.com/hooks/merchant-a',
});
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
} from 'daraja-ts';

try {
  await mpesa.stkPush({
    amount: 100,
    phone: '0712345678',
    accountReference: 'INV-001',
    callbackUrl: 'https://api.example.com/hooks/mpesa',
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
| `consumerKey` | `string` | Required* | Daraja Consumer Key (`cKey` deprecated alias supported). |
| `consumerSecret` | `string` | Required* | Daraja Consumer Secret (`cSecret` deprecated alias supported). |
| `environment` | `'sandbox' \| 'production'` | Required* | Safaricom Daraja environment (`env` deprecated alias supported). |
| `shortcode` | `string` | Required | Business Shortcode (5–7 digits). |
| `passkey` | `string` | Required | Lipa Na M-Pesa Online Passkey. |
| `maxRetries` | `number` | `3` | Retries for 5xx/429 responses (and idempotent network timeouts). Supports `0`. |
| `timeout` | `number` | `30000` | Request timeout in milliseconds. |
| `autoRefreshToken` | `boolean` | `true` | Automatically refreshes token before/upon expiration. |
| `tokenStorage` | `TokenStorage` | `MemoryTokenStorage` | Custom or built-in token persistence adapter. |
| `callbackUrl` | `string` | `undefined` | Default HTTPS callback URL for STK Push requests. |
| `resultUrl` | `string` | `undefined` | Default HTTPS result URL for B2C and Transaction Status requests. |
| `timeoutUrl` | `string` | `undefined` | Default HTTPS timeout URL for B2C and Transaction Status requests. |
| `initiatorName` | `string` | `undefined` | Daraja API initiator username (for B2C / Transaction Status). |
| `securityCredential` | `string` | `undefined` | RSA-encrypted initiator password from `generateSecurityCredential`. |
| `logger` | `MpesaLogger` | `undefined` | Optional structured logger (`debug`, `info`, `warn`, `error`) with secret redaction. |
| `hooks` | `MpesaHooks` | `undefined` | Optional telemetry lifecycle hooks (`onRequest`, `onResponse`, `onError`, `onRetry`, `onTokenRefresh`). |

---

## CLI (`daraja` / `mpesa-cli`)

```bash
npx daraja --help
npx daraja config
npx daraja token
npx daraja stk-push -p 254708374149 -a 10 -r INV-001
# `mpesa-cli` is also available as a backward-compatible alias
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

## Community & License

- **Contributing:** Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup and pull request guidelines.
- **Security:** See [SECURITY.md](SECURITY.md) for private vulnerability disclosure instructions.
- **License:** Released under the [MIT License](LICENSE).
