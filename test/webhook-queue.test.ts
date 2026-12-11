/**
 * Tests for Webhook Queue and pluggable logger
 */

import { EventEmitter } from 'events';
import { Request, Response } from 'express';

const mockQueueAdd = jest.fn();
const mockQueueGetWaitingCount = jest.fn();
const mockQueueGetActiveCount = jest.fn();
const mockQueueGetCompletedCount = jest.fn();
const mockQueueGetFailedCount = jest.fn();
const mockQueueGetDelayedCount = jest.fn();
const mockQueueClean = jest.fn();
const mockQueueClose = jest.fn();

let lastWorkerProcessor: ((job: { id: string; data: unknown }) => Promise<void>) | null = null;
let lastWorkerInstance: (EventEmitter & { close: jest.Mock }) | null = null;
let lastQueueEventsInstance: (EventEmitter & { close: jest.Mock }) | null = null;

const mockQueueCtor = jest.fn();
const mockWorkerCtor = jest.fn();
const mockQueueEventsCtor = jest.fn();

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation((name: string, opts: unknown) => {
    mockQueueCtor(name, opts);
    return {
      name,
      add: mockQueueAdd,
      getWaitingCount: mockQueueGetWaitingCount,
      getActiveCount: mockQueueGetActiveCount,
      getCompletedCount: mockQueueGetCompletedCount,
      getFailedCount: mockQueueGetFailedCount,
      getDelayedCount: mockQueueGetDelayedCount,
      clean: mockQueueClean,
      close: mockQueueClose,
    };
  }),
  Worker: jest
    .fn()
    .mockImplementation(
      (
        name: string,
        processor: (job: { id: string; data: unknown }) => Promise<void>,
        opts: unknown,
      ) => {
        mockWorkerCtor(name, opts);
        lastWorkerProcessor = processor;
        const emitter = new EventEmitter() as EventEmitter & { close: jest.Mock };
        emitter.close = jest.fn().mockResolvedValue(undefined);
        lastWorkerInstance = emitter;
        return emitter;
      },
    ),
  QueueEvents: jest.fn().mockImplementation((name: string, opts: unknown) => {
    mockQueueEventsCtor(name, opts);
    const emitter = new EventEmitter() as EventEmitter & { close: jest.Mock };
    emitter.close = jest.fn().mockResolvedValue(undefined);
    lastQueueEventsInstance = emitter;
    return emitter;
  }),
}));

const createdRedisClients: Array<{
  options: unknown;
  quit: jest.Mock;
  duplicate: jest.Mock;
}> = [];

jest.mock('ioredis', () => ({
  Redis: jest.fn().mockImplementation((options: unknown) => {
    const createClient = (opts: unknown) => {
      const client = {
        options: opts,
        quit: jest.fn().mockResolvedValue('OK'),
        duplicate: jest.fn(() => createClient({ duplicatedFrom: opts })),
      };
      createdRedisClients.push(client);
      return client;
    };
    return createClient(options);
  }),
}));

import {
  MpesaWebhookQueue,
  mpesaQueueMiddleware,
  processWebhook,
  resolveWebhookLogger,
  consoleWebhookLogger,
  silentWebhookLogger,
  WebhookQueueLogger,
  MpesaWebhookJob,
} from '../src/queue/webhook-queue';

describe('MpesaWebhookQueue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    createdRedisClients.length = 0;
    lastWorkerProcessor = null;
    lastWorkerInstance = null;
    lastQueueEventsInstance = null;

    mockQueueAdd.mockResolvedValue({ id: 'job-123' });
    mockQueueGetWaitingCount.mockResolvedValue(1);
    mockQueueGetActiveCount.mockResolvedValue(2);
    mockQueueGetCompletedCount.mockResolvedValue(3);
    mockQueueGetFailedCount.mockResolvedValue(4);
    mockQueueGetDelayedCount.mockResolvedValue(5);
    mockQueueClean.mockResolvedValue([]);
    mockQueueClose.mockResolvedValue(undefined);
  });

  describe('resolveWebhookLogger', () => {
    it('should return console logger by default, silent logger on false, and custom logger when passed', () => {
      expect(resolveWebhookLogger(undefined)).toBe(consoleWebhookLogger);
      expect(resolveWebhookLogger(false)).toBe(silentWebhookLogger);

      const custom: WebhookQueueLogger = { info: jest.fn(), error: jest.fn() };
      expect(resolveWebhookLogger(custom)).toBe(custom);

      expect(() => silentWebhookLogger.info('ignored')).not.toThrow();
      expect(() => silentWebhookLogger.error('ignored')).not.toThrow();
    });

    it('should forward consoleWebhookLogger calls to console.log and console.error', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

      consoleWebhookLogger.info('hello', { a: 1 });
      consoleWebhookLogger.error('boom', 'err');

      expect(logSpy).toHaveBeenCalledWith('hello', { a: 1 });
      expect(errSpy).toHaveBeenCalledWith('boom', 'err');
      logSpy.mockRestore();
      errSpy.mockRestore();
    });
  });

  it('should create dedicated duplicated Redis connection for QueueEvents and route events to custom logger', async () => {
    const logger: WebhookQueueLogger = { info: jest.fn(), error: jest.fn() };
    const queue = new MpesaWebhookQueue({
      queueName: 'custom-q',
      concurrency: 8,
      logger,
    });

    expect(createdRedisClients).toHaveLength(2);
    expect(mockQueueCtor).toHaveBeenCalledWith('custom-q', expect.any(Object));
    expect(mockQueueEventsCtor).toHaveBeenCalledWith('custom-q', {
      connection: createdRedisClients[1],
    });

    lastQueueEventsInstance?.emit('completed', { jobId: 'j1' });
    lastQueueEventsInstance?.emit('failed', { jobId: 'j2', failedReason: 'timeout' });
    lastQueueEventsInstance?.emit('progress', { jobId: 'j3', data: 50 });

    expect(logger.info).toHaveBeenCalledWith('📨 Webhook j1 processed successfully');
    expect(logger.error).toHaveBeenCalledWith('📨 Webhook j2 processing failed:', 'timeout');
    expect(logger.info).toHaveBeenCalledWith('📨 Webhook j3 progress:', 50);

    await queue.close();
    expect(mockQueueClose).toHaveBeenCalledTimes(1);
    expect(lastQueueEventsInstance?.close).toHaveBeenCalledTimes(1);
    expect(createdRedisClients[0].quit).toHaveBeenCalledTimes(1);
    expect(createdRedisClients[1].quit).toHaveBeenCalledTimes(1);
  });

  it('should add webhooks with expected priorities', async () => {
    const queue = new MpesaWebhookQueue({ logger: false });

    expect(await queue.addWebhook('stk_callback', { ok: 1 })).toBe('job-123');
    expect(mockQueueAdd).toHaveBeenLastCalledWith(
      'stk_callback',
      expect.objectContaining({ type: 'stk_callback', payload: { ok: 1 } }),
      { priority: 1 },
    );

    await queue.addWebhook('c2b_callback', { ok: 2 });
    expect(mockQueueAdd).toHaveBeenLastCalledWith('c2b_callback', expect.any(Object), {
      priority: 1,
    });

    await queue.addWebhook('b2c_result', { ok: 3 });
    expect(mockQueueAdd).toHaveBeenLastCalledWith('b2c_result', expect.any(Object), {
      priority: 2,
    });

    await queue.addWebhook('timeout', { ok: 4 });
    expect(mockQueueAdd).toHaveBeenLastCalledWith('timeout', expect.any(Object), { priority: 3 });

    await queue.close();
  });

  it('should honor constructor concurrency, silence console when logger is false, and clean up worker connection', async () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const logger: WebhookQueueLogger = { info: jest.fn(), error: jest.fn() };

    const silentQueue = new MpesaWebhookQueue({ concurrency: 12, logger: false });
    const handler = jest.fn().mockResolvedValue(undefined);

    silentQueue.startProcessing(handler);
    expect(mockWorkerCtor).toHaveBeenCalledWith('mpesa-webhooks', {
      connection: createdRedisClients[2],
      concurrency: 12,
    });

    const jobData: MpesaWebhookJob = {
      type: 'stk_callback',
      payload: { test: true },
      timestamp: Date.now(),
    };
    await lastWorkerProcessor?.({ id: 'w-1', data: jobData });
    expect(handler).toHaveBeenCalledWith(jobData);

    lastWorkerInstance?.emit('completed', { id: 'w-1' });
    lastWorkerInstance?.emit('failed', { id: 'w-1' }, new Error('worker failed'));

    expect(logSpy).not.toHaveBeenCalled();
    expect(errSpy).not.toHaveBeenCalled();

    await silentQueue.close();
    expect(lastWorkerInstance?.close).toHaveBeenCalledTimes(1);
    expect(createdRedisClients[2].quit).toHaveBeenCalledTimes(1);

    const loggedQueue = new MpesaWebhookQueue({ concurrency: 4, logger });
    loggedQueue.startProcessing(handler, 2);
    expect(mockWorkerCtor).toHaveBeenLastCalledWith('mpesa-webhooks', {
      connection: expect.any(Object),
      concurrency: 2,
    });
    await lastWorkerProcessor?.({ id: 'w-2', data: jobData });
    lastWorkerInstance?.emit('completed', { id: 'w-2' });
    lastWorkerInstance?.emit('failed', { id: 'w-2' }, new Error('bad'));

    expect(logger.info).toHaveBeenCalledWith('Processing webhook job w-2 (stk_callback)');
    expect(logger.info).toHaveBeenCalledWith('✅ Job w-2 completed successfully');
    expect(logger.error).toHaveBeenCalledWith('❌ Job w-2 failed:', 'bad');

    await loggedQueue.close();
    logSpy.mockRestore();
    errSpy.mockRestore();
  });

  it('should return queue stats and clean old jobs', async () => {
    const queue = new MpesaWebhookQueue({ logger: false });
    const stats = await queue.getStats();
    expect(stats).toEqual({
      waiting: 1,
      active: 2,
      completed: 3,
      failed: 4,
      delayed: 5,
    });

    await queue.clean(5000);
    expect(mockQueueClean).toHaveBeenCalledWith(5000, 100, 'completed');
    expect(mockQueueClean).toHaveBeenCalledWith(5000, 100, 'failed');

    await queue.close();
  });

  describe('mpesaQueueMiddleware', () => {
    function createRes() {
      const res: Partial<Response> = {};
      res.status = jest.fn().mockReturnValue(res);
      res.json = jest.fn().mockReturnValue(res);
      return res as Response & { status: jest.Mock; json: jest.Mock };
    }

    it('should detect webhook type from payload and path and enqueue job', async () => {
      const queue = new MpesaWebhookQueue({ logger: false });
      const addSpy = jest.spyOn(queue, 'addWebhook').mockResolvedValue('q-1');
      const middleware = mpesaQueueMiddleware(queue);

      const cases: Array<{ path: string; body: Record<string, unknown>; expected: string }> = [
        { path: '/cb', body: { Body: { stkCallback: {} } }, expected: 'stk_callback' },
        { path: '/cb', body: { Result: {} }, expected: 'b2c_result' },
        { path: '/cb', body: { TransID: 'TX1' }, expected: 'c2b_callback' },
        { path: '/api/timeout', body: {}, expected: 'timeout' },
        { path: '/api/b2c-result', body: {}, expected: 'b2c_result' },
        { path: '/api/stk-hook', body: {}, expected: 'stk_callback' },
        { path: '/api/other', body: {}, expected: 'c2b_callback' },
      ];

      for (const testCase of cases) {
        const req = {
          path: testCase.path,
          body: testCase.body,
          ip: '127.0.0.1',
          get: jest.fn().mockReturnValue('jest'),
        } as unknown as Request;
        const res = createRes();
        await middleware(req, res);

        expect(addSpy).toHaveBeenLastCalledWith(
          testCase.expected,
          testCase.body,
          expect.objectContaining({ ip: '127.0.0.1', userAgent: 'jest' }),
        );
        expect(res.json).toHaveBeenCalledWith({
          ResultCode: 0,
          ResultDesc: 'Success',
          QueueJobId: 'q-1',
        });
      }

      await queue.close();
    });

    it('should log error via middleware logger and return 500 when enqueueing fails', async () => {
      const queue = new MpesaWebhookQueue({ logger: false });
      jest.spyOn(queue, 'addWebhook').mockRejectedValue(new Error('Redis down'));
      const customLogger: WebhookQueueLogger = { info: jest.fn(), error: jest.fn() };
      const middleware = mpesaQueueMiddleware(queue, { logger: customLogger });

      const req = {
        path: '/api/stk',
        body: {},
        ip: '127.0.0.1',
        get: jest.fn(),
      } as unknown as Request;
      const res = createRes();

      await middleware(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        ResultCode: 1,
        ResultDesc: 'Internal server error',
      });
      expect(customLogger.error).toHaveBeenCalledWith('Queue middleware error:', expect.any(Error));

      await queue.close();
    });
  });

  describe('processWebhook', () => {
    it('should handle all webhook types using provided logger and rethrow on error', async () => {
      const logger: WebhookQueueLogger = { info: jest.fn(), error: jest.fn() };
      const types: Array<MpesaWebhookJob['type']> = [
        'stk_callback',
        'c2b_callback',
        'b2c_result',
        'timeout',
      ];

      for (const type of types) {
        await processWebhook({ type, payload: { type }, timestamp: Date.now() }, logger);
      }

      expect(logger.info).toHaveBeenCalledTimes(8);

      const failingLogger: WebhookQueueLogger = {
        info: jest
          .fn()
          .mockImplementationOnce(() => undefined)
          .mockImplementationOnce(() => {
            throw new Error('handler failure');
          }),
        error: jest.fn(),
      };

      await expect(
        processWebhook({ type: 'stk_callback', payload: {}, timestamp: Date.now() }, failingLogger),
      ).rejects.toThrow('handler failure');
      expect(failingLogger.error).toHaveBeenCalledWith(
        'Error processing stk_callback:',
        expect.any(Error),
      );
    });
  });
});
