# Advanced Features Guide

This guide covers advanced features of the Adams MPesa SDK including CLI tools, token storage adapters, webhook queue processing, and framework integrations.

## 📦 Table of Contents

- [CLI Tool](#cli-tool)
- [Custom Token Storage Adapters](#custom-token-storage-adapters)
- [Webhook Queue Processing](#webhook-queue-processing)
- [Framework Integrations](#framework-integrations)

---

## 🖥️ CLI Tool

The SDK includes a command-line interface (`mpesa-cli`) for testing and interacting with the M-Pesa Daraja API.

### Installation

The CLI is automatically available after installing the package globally:

```bash
npm install -g adams-mpesa-sdk
```

Or run via `npx`:

```bash
npx mpesa-cli --help
```

### Configuration

Create a `.env` file in your current directory:

```env
MPESA_CONSUMER_KEY=your_consumer_key
MPESA_CONSUMER_SECRET=your_consumer_secret
MPESA_SHORTCODE=174379
MPESA_PASSKEY=your_passkey
MPESA_ENVIRONMENT=sandbox
MPESA_CALLBACK_URL=https://yourdomain.com/callback
```

### Available Commands

1. **STK Push:**
   ```bash
   mpesa-cli stk-push \
     --phone 254712345678 \
     --amount 100 \
     --reference ORDER-123 \
     --description "Payment for order"
   ```
2. **Query STK Push Status:**
   ```bash
   mpesa-cli stk-query --id ws_CO_27112025130000123456789
   ```
3. **Register C2B URLs:**
   ```bash
   mpesa-cli c2b-register \
     --validation https://yourdomain.com/validation \
     --confirmation https://yourdomain.com/confirmation
   ```
4. **B2C Payment:**
   ```bash
   mpesa-cli b2c \
     --phone 254712345678 \
     --amount 500 \
     --type SalaryPayment \
     --occasion "Monthly Salary" \
     --remarks "Salary payment"
   ```
5. **Generate Token / View Config:**
   ```bash
   mpesa-cli token
   mpesa-cli config
   ```

---

## 🔐 Custom Token Storage Adapters

By default, the SDK caches OAuth tokens in memory (`MemoryTokenStorage`). For production and multi-instance deployments, pass any `TokenStorage` adapter via `tokenStorage` on `MpesaConfig`.

### Available Adapters

#### 1. Memory Storage (Default)

```typescript
import { MemoryTokenStorage } from 'adams-mpesa-sdk';

const tokenStorage = new MemoryTokenStorage();
```

#### 2. Redis Storage

For distributed systems and multiple server instances (compatible with `ioredis` and `node-redis` v4+):

```typescript
import Mpesa, { RedisTokenStorage } from 'adams-mpesa-sdk';
import Redis from 'ioredis';

const redis = new Redis({
  host: 'localhost',
  port: 6379,
});

const tokenStorage = new RedisTokenStorage(redis, {
  keyPrefix: 'mpesa', // Default: 'mpesa:token'
});

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'production',
  tokenStorage,
});
```

#### 3. File Storage

Persists the token JSON file with `0600` owner-only permissions:

```typescript
import Mpesa, { FileTokenStorage } from 'adams-mpesa-sdk';

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'sandbox',
  tokenStorage: new FileTokenStorage('.mpesa-token.json'),
});
```

#### 4. MongoDB Storage

```typescript
import Mpesa, { MongoDBTokenStorage } from 'adams-mpesa-sdk';
import { MongoClient } from 'mongodb';

const client = new MongoClient('mongodb://localhost:27017');
await client.connect();
const collection = client.db('myapp').collection('mpesa_tokens');

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'production',
  tokenStorage: new MongoDBTokenStorage(collection),
});
```

### Creating a Custom Storage Adapter

Implement the `TokenStorage` interface:

```typescript
import { TokenStorage } from 'adams-mpesa-sdk';

export class CustomTokenStorage implements TokenStorage {
  async set(token: string, expiresIn: number): Promise<void> {
    // Store token with expiry in seconds
  }

  async get(): Promise<string | null> {
    // Return token if valid, null otherwise
    return null;
  }

  async clear(): Promise<void> {
    // Clear stored token
  }

  async isValid(): Promise<boolean> {
    return (await this.get()) !== null;
  }
}
```

---

## ⚡ Webhook Queue Processing

Handle high-volume M-Pesa callbacks asynchronously using the optional BullMQ integration in `src/queue/webhook-queue.ts`.

### Installation

```bash
npm install bullmq ioredis
```

### Basic Setup & Custom Logger

`WebhookQueueOptions` accepts an optional `logger` option (`WebhookQueueLogger | false`):
- Omit `logger` to use `console` (default).
- Pass a Pino or Winston logger (`{ info, error }`) to route all queue/worker logs.
- Pass `logger: false` to silence all queue logs (`silentWebhookLogger`).

```typescript
import pino from 'pino';
import { MpesaWebhookQueue } from './src/queue/webhook-queue';

const logger = pino();

const webhookQueue = new MpesaWebhookQueue({
  redis: {
    host: 'localhost',
    port: 6379,
  },
  queueName: 'mpesa-webhooks',
  concurrency: 5,
  removeOnComplete: 100,
  logger, // or `false` to silence logs
});

webhookQueue.startProcessing(async (job) => {
  if (job.type === 'stk_callback') {
    // Verify with `mpesa.stkQuery(...)` and update your database
  }
});
```

### Express Middleware Integration

```typescript
import express from 'express';
import { MpesaWebhookQueue, mpesaQueueMiddleware } from './src/queue/webhook-queue';

const app = express();
app.use(express.json());

const webhookQueue = new MpesaWebhookQueue({ logger: false });

app.post('/api/mpesa/callback', mpesaQueueMiddleware(webhookQueue));
```

### Queue Statistics & Cleanup

```typescript
const stats = await webhookQueue.getStats();
console.log(stats); // { waiting, active, completed, failed, delayed }

await webhookQueue.clean(24 * 60 * 60 * 1000);
await webhookQueue.close();
```

---

## 🚀 Framework Integrations

- **NestJS:** See [examples/nestjs-integration.ts](examples/nestjs-integration.ts)
- **Next.js App Router:** See [examples/nextjs-integration.ts](examples/nextjs-integration.ts)
- **Express STK Push:** See [examples/express-stk-push.ts](examples/express-stk-push.ts)
- **Callback Security:** See [examples/callback-handling.ts](examples/callback-handling.ts)

---

## 📝 Production Setup Example

```typescript
import express from 'express';
import Mpesa, { RedisTokenStorage, mpesaCallbackMiddleware, MpesaRequest } from 'adams-mpesa-sdk';
import Redis from 'ioredis';

const redis = new Redis({
  host: process.env.REDIS_HOST,
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  password: process.env.REDIS_PASSWORD,
});

const mpesa = new Mpesa({
  consumerKey: process.env.MPESA_CONSUMER_KEY!,
  consumerSecret: process.env.MPESA_CONSUMER_SECRET!,
  shortcode: process.env.MPESA_SHORTCODE!,
  passkey: process.env.MPESA_PASSKEY!,
  environment: 'production',
  tokenStorage: new RedisTokenStorage(redis),
  callbackUrl: `${process.env.APP_URL}/api/mpesa/callback?token=${process.env.MPESA_CALLBACK_SECRET_TOKEN}`,
});

const app = express();
app.set('trust proxy', 1);
app.use(express.json());

app.post('/api/payment/initiate', async (req, res) => {
  try {
    const response = await mpesa.stkPush({
      amount: req.body.amount,
      phone: req.body.phone,
      accountReference: req.body.reference,
      transactionDesc: 'Payment',
    });
    res.json({ success: true, data: response });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Payment initiation failed';
    res.status(500).json({ success: false, message });
  }
});

app.post(
  '/api/mpesa/callback',
  mpesaCallbackMiddleware({
    secretToken: process.env.MPESA_CALLBACK_SECRET_TOKEN,
    allowedIps: ['196.201.214.200'],
  }),
  async (req: MpesaRequest, res) => {
    if (req.mpesa?.ResultCode === 0 && req.mpesa.CheckoutRequestID) {
      const verification = await mpesa.stkQuery({
        checkoutRequestId: req.mpesa.CheckoutRequestID,
      });
      if (verification.ResultCode === '0') {
        // Fulfill order
      }
    }
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  },
);

app.listen(3000, () => {
  console.log('Server running on port 3000');
});
```

---

## 🤝 Need Help?

- **Documentation**: [GitHub README](https://github.com/ADAMSmugwe/mpesa-API-wrapper-for-node.js)
- **Issues**: [GitHub Issues](https://github.com/ADAMSmugwe/mpesa-API-wrapper-for-node.js/issues)
- **Email**: mugweadams439@gmail.com
