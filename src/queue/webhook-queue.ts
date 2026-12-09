/**
 * Webhook Queue Processor using BullMQ
 * Handles MPesa callbacks asynchronously with retries and error handling
 *
 * Install: npm install bullmq ioredis
 */

import { Queue, Worker, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { Request, Response } from 'express';

export type WebhookPayload = Record<string, unknown>;

export interface MpesaWebhookJob {
  type: 'stk_callback' | 'c2b_callback' | 'b2c_result' | 'timeout';
  payload: WebhookPayload;
  timestamp: number;
  metadata?: Record<string, unknown>;
}

export interface WebhookQueueOptions {
  redis?: {
    host?: string;
    port?: number;
    password?: string;
    db?: number;
  };
  queueName?: string;
  concurrency?: number;
  removeOnComplete?: boolean | number;
  removeOnFail?: boolean | number;
}

/**
 * MPesa Webhook Queue Manager
 */
export class MpesaWebhookQueue {
  private queue: Queue<MpesaWebhookJob>;
  private worker: Worker<MpesaWebhookJob> | null = null;
  private workerConnection: Redis | null = null;
  private queueEvents: QueueEvents;
  private queueEventsConnection: Redis;
  private connection: Redis;
  private readonly defaultConcurrency: number;

  constructor(options: WebhookQueueOptions = {}) {
    const {
      redis = {},
      queueName = 'mpesa-webhooks',
      concurrency = 5,
      removeOnComplete = 100,
      removeOnFail = false,
    } = options;

    this.defaultConcurrency = concurrency;

    // Create base Redis connection
    this.connection = new Redis({
      host: redis.host || 'localhost',
      port: redis.port || 6379,
      password: redis.password,
      db: redis.db || 0,
      maxRetriesPerRequest: null,
    });

    // Create queue
    this.queue = new Queue<MpesaWebhookJob>(queueName, {
      connection: this.connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete,
        removeOnFail,
      },
    });

    // Dedicated connection for QueueEvents (BullMQ requires blocking connections not to be shared)
    this.queueEventsConnection = this.connection.duplicate();
    this.queueEvents = new QueueEvents(queueName, {
      connection: this.queueEventsConnection,
    });

    this.setupEventListeners();
  }

  /**
   * Add a webhook to the queue
   */
  async addWebhook(
    type: MpesaWebhookJob['type'],
    payload: WebhookPayload,
    metadata?: Record<string, unknown>,
  ): Promise<string> {
    const job = await this.queue.add(
      type,
      {
        type,
        payload,
        timestamp: Date.now(),
        metadata,
      },
      {
        priority: this.getPriority(type),
      },
    );

    return job.id ?? '';
  }

  /**
   * Process webhooks with a handler function
   */
  startProcessing(handler: (job: MpesaWebhookJob) => Promise<void>, concurrency?: number): void {
    const effectiveConcurrency = concurrency ?? this.defaultConcurrency;
    this.workerConnection = this.connection.duplicate();

    this.worker = new Worker<MpesaWebhookJob>(
      this.queue.name,
      async (job) => {
        console.log(`Processing webhook job ${job.id} (${job.data.type})`);
        await handler(job.data);
      },
      {
        connection: this.workerConnection,
        concurrency: effectiveConcurrency,
      },
    );

    this.worker.on('completed', (job) => {
      console.log(`✅ Job ${job.id} completed successfully`);
    });

    this.worker.on('failed', (job, error) => {
      console.error(`❌ Job ${job?.id} failed:`, error.message);
    });
  }

  /**
   * Stop processing webhooks
   */
  async stopProcessing(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
      this.worker = null;
    }
    if (this.workerConnection) {
      await this.workerConnection.quit();
      this.workerConnection = null;
    }
  }

  /**
   * Get queue statistics
   */
  async getStats(): Promise<{
    waiting: number;
    active: number;
    completed: number;
    failed: number;
    delayed: number;
  }> {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      this.queue.getWaitingCount(),
      this.queue.getActiveCount(),
      this.queue.getCompletedCount(),
      this.queue.getFailedCount(),
      this.queue.getDelayedCount(),
    ]);

    return { waiting, active, completed, failed, delayed };
  }

  async clean(grace: number = 24 * 60 * 60 * 1000): Promise<void> {
    await this.queue.clean(grace, 100, 'completed');
    await this.queue.clean(grace, 100, 'failed');
  }

  /**
   * Close all connections
   */
  async close(): Promise<void> {
    await this.stopProcessing();
    await this.queue.close();
    await this.queueEvents.close();
    await this.queueEventsConnection.quit();
    await this.connection.quit();
  }

  private getPriority(type: MpesaWebhookJob['type']): number {
    // Higher priority for time-sensitive callbacks
    switch (type) {
      case 'stk_callback':
        return 1;
      case 'c2b_callback':
        return 1;
      case 'b2c_result':
        return 2;
      case 'timeout':
        return 3;
      default:
        return 5;
    }
  }

  private setupEventListeners(): void {
    this.queueEvents.on('completed', ({ jobId }) => {
      console.log(`📨 Webhook ${jobId} processed successfully`);
    });

    this.queueEvents.on('failed', ({ jobId, failedReason }) => {
      console.error(`📨 Webhook ${jobId} processing failed:`, failedReason);
    });

    this.queueEvents.on('progress', ({ jobId, data }) => {
      console.log(`📨 Webhook ${jobId} progress:`, data);
    });
  }
}

function detectWebhookType(req: Request): MpesaWebhookJob['type'] {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const stkBody = body.Body as Record<string, unknown> | undefined;

  if (stkBody && typeof stkBody === 'object' && 'stkCallback' in stkBody) {
    return 'stk_callback';
  }
  if ('Result' in body) {
    return 'b2c_result';
  }
  if ('TransID' in body || 'TransactionType' in body) {
    return 'c2b_callback';
  }

  const lowerPath = req.path.toLowerCase();
  if (lowerPath.includes('timeout')) {
    return 'timeout';
  }
  if (lowerPath.includes('b2c')) {
    return 'b2c_result';
  }
  if (lowerPath.includes('stk')) {
    return 'stk_callback';
  }
  return 'c2b_callback';
}

/**
 * Express Middleware with Queue Integration
 */
export function mpesaQueueMiddleware(webhookQueue: MpesaWebhookQueue) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const type = detectWebhookType(req);
      const payload = req.body && typeof req.body === 'object' ? (req.body as WebhookPayload) : {};

      const jobId = await webhookQueue.addWebhook(type, payload, {
        ip: req.ip,
        userAgent: req.get('user-agent'),
        timestamp: new Date().toISOString(),
      });

      res.json({
        ResultCode: 0,
        ResultDesc: 'Success',
        QueueJobId: jobId,
      });
    } catch (error) {
      console.error('Queue middleware error:', error);
      res.status(500).json({
        ResultCode: 1,
        ResultDesc: 'Internal server error',
      });
    }
  };
}

export async function processWebhook(job: MpesaWebhookJob): Promise<void> {
  const { type, payload, timestamp } = job;

  console.log(`Processing ${type} webhook from ${new Date(timestamp).toISOString()}`);

  try {
    switch (type) {
      case 'stk_callback':
        await handleSTKCallback(payload);
        break;
      case 'c2b_callback':
        await handleC2BCallback(payload);
        break;
      case 'b2c_result':
        await handleB2CResult(payload);
        break;
      case 'timeout':
        await handleTimeout(payload);
        break;
    }
  } catch (error) {
    console.error(`Error processing ${type}:`, error);
    throw error; // Let BullMQ handle retries
  }
}

async function handleSTKCallback(payload: WebhookPayload): Promise<void> {
  console.log('STK Callback:', payload);
}

async function handleC2BCallback(payload: WebhookPayload): Promise<void> {
  console.log('C2B Callback:', payload);
}

async function handleB2CResult(payload: WebhookPayload): Promise<void> {
  console.log('B2C Result:', payload);
}

async function handleTimeout(payload: WebhookPayload): Promise<void> {
  console.log('Timeout:', payload);
}
