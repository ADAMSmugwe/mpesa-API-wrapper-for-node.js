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

/**
 * Minimal logger contract. Compatible with `console`, Pino (`logger.info(msg, ...args)`)
 * and Winston (`logger.info(message, ...meta)`).
 */
export interface WebhookQueueLogger {
  info(message: string, ...meta: unknown[]): void;
  error(message: string, ...meta: unknown[]): void;
}

/** Default logger: forwards to `console` (preserves pre-2.0.1 output). */
export const consoleWebhookLogger: WebhookQueueLogger = {
  info: (message, ...meta) => console.log(message, ...meta),
  error: (message, ...meta) => console.error(message, ...meta),
};

/** No-op logger that discards all output. */
export const silentWebhookLogger: WebhookQueueLogger = {
  info: () => undefined,
  error: () => undefined,
};

/**
 * Normalizes the `logger` option: `undefined` → console, `false` → silent, otherwise the given logger.
 */
export function resolveWebhookLogger(logger?: WebhookQueueLogger | false): WebhookQueueLogger {
  if (logger === false) {
    return silentWebhookLogger;
  }
  return logger ?? consoleWebhookLogger;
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
  /**
   * Where queue/worker logs go. Defaults to `console`.
   * Pass a Pino/Winston instance to route logs, or `false` to silence them entirely.
   */
  logger?: WebhookQueueLogger | false;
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
  /** Logger used by the queue, worker and (by default) `mpesaQueueMiddleware`. */
  public readonly logger: WebhookQueueLogger;

  constructor(options: WebhookQueueOptions = {}) {
    const {
      redis = {},
      queueName = 'mpesa-webhooks',
      concurrency = 5,
      removeOnComplete = 100,
      removeOnFail = false,
      logger,
    } = options;

    this.defaultConcurrency = concurrency;
    this.logger = resolveWebhookLogger(logger);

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
        this.logger.info(`Processing webhook job ${job.id} (${job.data.type})`);
        await handler(job.data);
      },
      {
        connection: this.workerConnection,
        concurrency: effectiveConcurrency,
      },
    );

    this.worker.on('completed', (job) => {
      this.logger.info(`✅ Job ${job.id} completed successfully`);
    });

    this.worker.on('failed', (job, error) => {
      this.logger.error(`❌ Job ${job?.id} failed:`, error.message);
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
      this.logger.info(`📨 Webhook ${jobId} processed successfully`);
    });

    this.queueEvents.on('failed', ({ jobId, failedReason }) => {
      this.logger.error(`📨 Webhook ${jobId} processing failed:`, failedReason);
    });

    this.queueEvents.on('progress', ({ jobId, data }) => {
      this.logger.info(`📨 Webhook ${jobId} progress:`, data);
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
 * Express Middleware with Queue Integration.
 * Logs via `options.logger` (falls back to the queue's logger).
 */
export function mpesaQueueMiddleware(
  webhookQueue: MpesaWebhookQueue,
  options: { logger?: WebhookQueueLogger | false } = {},
) {
  const logger =
    options.logger === undefined ? webhookQueue.logger : resolveWebhookLogger(options.logger);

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
      logger.error('Queue middleware error:', error);
      res.status(500).json({
        ResultCode: 1,
        ResultDesc: 'Internal server error',
      });
    }
  };
}

/**
 * Reference job handler that only logs each webhook. Replace it with your own handler
 * (e.g. `queue.startProcessing(myHandler)`) that updates orders after verifying the payment.
 */
export async function processWebhook(
  job: MpesaWebhookJob,
  logger: WebhookQueueLogger | false = consoleWebhookLogger,
): Promise<void> {
  const log = resolveWebhookLogger(logger);
  const { type, payload, timestamp } = job;

  log.info(`Processing ${type} webhook from ${new Date(timestamp).toISOString()}`);

  try {
    switch (type) {
      case 'stk_callback':
        await handleSTKCallback(payload, log);
        break;
      case 'c2b_callback':
        await handleC2BCallback(payload, log);
        break;
      case 'b2c_result':
        await handleB2CResult(payload, log);
        break;
      case 'timeout':
        await handleTimeout(payload, log);
        break;
    }
  } catch (error) {
    log.error(`Error processing ${type}:`, error);
    throw error; // Let BullMQ handle retries
  }
}

async function handleSTKCallback(payload: WebhookPayload, log: WebhookQueueLogger): Promise<void> {
  log.info('STK Callback:', payload);
}

async function handleC2BCallback(payload: WebhookPayload, log: WebhookQueueLogger): Promise<void> {
  log.info('C2B Callback:', payload);
}

async function handleB2CResult(payload: WebhookPayload, log: WebhookQueueLogger): Promise<void> {
  log.info('B2C Result:', payload);
}

async function handleTimeout(payload: WebhookPayload, log: WebhookQueueLogger): Promise<void> {
  log.info('Timeout:', payload);
}
