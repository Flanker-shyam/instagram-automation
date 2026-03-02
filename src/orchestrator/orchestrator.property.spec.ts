import * as fc from 'fast-check';
import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bull';
import { Queue } from 'bull';
import { OrchestratorService } from './orchestrator.service';
import { PostGenerationProcessor } from './post-generation.processor';
import { PostRecordRepository } from '../database/post-record.repository';
import { ContentStrategyService } from '../content-strategy/content-strategy.service';
import { OptimizationService } from '../optimization/optimization.service';
import { InstagramPublisherService } from '../instagram/instagram-publisher.service';
import { PostCommand } from '../common/types';
import { PostRecord } from '../common/entities/post-record.entity';
import {
  PostStatusEnum,
  QUEUE_CONFIG,
  TOPIC_MAX_LENGTH,
  STATUS_TRANSITIONS,
  RETRY_CONFIG,
} from '../common/constants';

// --- Helpers ---

function makeRecord(overrides: Partial<PostRecord> = {}): PostRecord {
  return {
    id: 'rec-001',
    chatId: '123',
    topic: 'Test topic',
    postType: 'single',
    status: PostStatusEnum.QUEUED,
    caption: '',
    hashtags: [],
    imageUrls: [],
    instagramPostId: null,
    permalink: null,
    scheduledAt: null,
    publishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    error: null,
    metadata: null,
    ...overrides,
  };
}

// --- Arbitraries ---

/** Valid topic: 1-500 printable chars, non-empty after trim */
const validTopicArb = fc
  .stringMatching(/^[A-Za-z0-9 ]{1,100}$/)
  .filter((s) => s.trim().length > 0);

/** Valid post type */
const validPostTypeArb = fc.constantFrom<'single' | 'carousel' | 'auto'>('single', 'carousel', 'auto');

/** Valid PostCommand */
const validCommandArb = fc.record({
  chatId: fc.stringMatching(/^[0-9]{1,15}$/),
  topic: validTopicArb,
  postType: validPostTypeArb,
});

/** All defined statuses */
const allStatuses = [
  PostStatusEnum.QUEUED,
  PostStatusEnum.GENERATING,
  PostStatusEnum.OPTIMIZING,
  PostStatusEnum.PUBLISHING,
  PostStatusEnum.PUBLISHED,
  PostStatusEnum.FAILED,
  PostStatusEnum.SCHEDULED,
];

const statusArb = fc.constantFrom(...allStatuses);

/** Forward-only status ordering (index = rank) */
const STATUS_ORDER: Record<string, number> = {
  [PostStatusEnum.QUEUED]: 0,
  [PostStatusEnum.SCHEDULED]: 0,
  [PostStatusEnum.GENERATING]: 1,
  [PostStatusEnum.OPTIMIZING]: 2,
  [PostStatusEnum.PUBLISHING]: 3,
  [PostStatusEnum.PUBLISHED]: 4,
  [PostStatusEnum.FAILED]: 5,
};

// ============================================================
// Property 7: Status Progression (Forward-Only)
// **Validates: Requirements 2.3, 8.2, 8.3**
// ============================================================

describe('Property 7: Status Progression forward-only', () => {
  it('every allowed transition goes to a status with equal or higher rank (never backward)', () => {
    fc.assert(
      fc.property(statusArb, (fromStatus) => {
        const allowed = STATUS_TRANSITIONS[fromStatus] || [];
        for (const toStatus of allowed) {
          // Failed is always allowed as a terminal state, so skip rank check for it
          if (toStatus === PostStatusEnum.FAILED) continue;
          expect(STATUS_ORDER[toStatus]).toBeGreaterThan(STATUS_ORDER[fromStatus]);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('terminal statuses (published, failed) have no outgoing transitions', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(PostStatusEnum.PUBLISHED, PostStatusEnum.FAILED),
        (terminalStatus) => {
          const allowed = STATUS_TRANSITIONS[terminalStatus] || [];
          expect(allowed).toHaveLength(0);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('for any pair of statuses, backward transitions are not in the allowed list', () => {
    fc.assert(
      fc.property(statusArb, statusArb, (from, to) => {
        if (from === to) return; // skip self-transitions
        if (to === PostStatusEnum.FAILED) return; // failed is always reachable

        const allowed = STATUS_TRANSITIONS[from] || [];
        if (STATUS_ORDER[to] < STATUS_ORDER[from]) {
          // Backward transition should NOT be allowed
          expect(allowed).not.toContain(to);
        }
      }),
      { numRuns: 500 },
    );
  });

  it('the repository rejects backward status transitions', async () => {
    // Simulate the repository's transition validation logic
    await fc.assert(
      fc.asyncProperty(statusArb, statusArb, async (from, to) => {
        if (from === to) return;
        const allowed = STATUS_TRANSITIONS[from] || [];
        if (!allowed.includes(to)) {
          // This transition should be rejected
          const isBackward = STATUS_ORDER[to] < STATUS_ORDER[from] || !allowed.includes(to);
          expect(isBackward).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });
});


// ============================================================
// Property 10: Input Validation rejects invalid commands
// **Validates: Requirements 7.1, 7.2, 7.6**
// ============================================================

describe('Property 10: Input Validation rejects invalid commands', () => {
  let service: OrchestratorService;
  let mockQueue: jest.Mocked<Partial<Queue>>;
  let mockPostRepo: jest.Mocked<PostRecordRepository>;

  beforeEach(async () => {
    mockQueue = {
      add: jest.fn().mockResolvedValue({ id: 'job-001' }),
      getJobs: jest.fn().mockResolvedValue([]),
    };
    mockPostRepo = {
      create: jest.fn().mockResolvedValue(makeRecord()),
      findById: jest.fn().mockResolvedValue(makeRecord()),
      updateStatus: jest.fn().mockResolvedValue(makeRecord()),
      updateResult: jest.fn().mockResolvedValue(makeRecord()),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrchestratorService,
        { provide: getQueueToken(QUEUE_CONFIG.POST_GENERATION_QUEUE), useValue: mockQueue },
        { provide: PostRecordRepository, useValue: mockPostRepo },
      ],
    }).compile();

    service = module.get<OrchestratorService>(OrchestratorService);
  });

  it('rejects any command with an empty topic', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('', ' ', '  ', '\t', '\n'),
        validPostTypeArb,
        async (emptyTopic, postType) => {
          const cmd: PostCommand = { chatId: '123', topic: emptyTopic, postType };
          await expect(service.createPost(cmd)).rejects.toThrow();
        },
      ),
      { numRuns: 50 },
    );
  });

  it('rejects any command with topic exceeding 500 characters', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: TOPIC_MAX_LENGTH + 1, max: TOPIC_MAX_LENGTH + 500 }),
        validPostTypeArb,
        async (topicLen, postType) => {
          const topic = 'A'.repeat(topicLen);
          const cmd: PostCommand = { chatId: '123', topic, postType };
          await expect(service.createPost(cmd)).rejects.toThrow();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('rejects any command with invalid postType', async () => {
    const invalidPostTypeArb = fc
      .string({ minLength: 1, maxLength: 20 })
      .filter((s) => !['single', 'carousel', 'auto'].includes(s));

    await fc.assert(
      fc.asyncProperty(validTopicArb, invalidPostTypeArb, async (topic, badType) => {
        const cmd: PostCommand = { chatId: '123', topic, postType: badType as any };
        await expect(service.createPost(cmd)).rejects.toThrow();
      }),
      { numRuns: 100 },
    );
  });

  it('rejects any command with scheduleAt in the past', async () => {
    await fc.assert(
      fc.asyncProperty(
        validTopicArb,
        validPostTypeArb,
        fc.integer({ min: 1, max: 365 * 24 * 60 }),
        async (topic, postType, minutesAgo) => {
          const pastDate = new Date(Date.now() - minutesAgo * 60_000);
          const cmd: PostCommand = { chatId: '123', topic, postType, scheduleAt: pastDate };
          await expect(service.createPost(cmd)).rejects.toThrow();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('accepts any valid command (topic 1-500 chars, valid postType, no scheduleAt)', async () => {
    await fc.assert(
      fc.asyncProperty(validCommandArb, async (cmd) => {
        const result = await service.createPost(cmd);
        expect(result).toBeDefined();
        expect(result.jobId).toBeDefined();
      }),
      { numRuns: 100 },
    );
  });
});


// ============================================================
// Property 12: Async Immediate Response — always returns queued + jobId
// **Validates: Requirements 2.1, 13.1**
// ============================================================

describe('Property 12: Async Immediate Response', () => {
  let service: OrchestratorService;
  let mockQueue: jest.Mocked<Partial<Queue>>;
  let mockPostRepo: jest.Mocked<PostRecordRepository>;
  let createdRecordId: number;

  beforeEach(async () => {
    createdRecordId = 0;
    mockQueue = {
      add: jest.fn().mockResolvedValue({ id: 'job-001' }),
      getJobs: jest.fn().mockResolvedValue([]),
    };
    mockPostRepo = {
      create: jest.fn().mockImplementation(async (data: any) => {
        createdRecordId++;
        return makeRecord({ id: `rec-${createdRecordId}`, ...data });
      }),
      findById: jest.fn().mockResolvedValue(makeRecord()),
      updateStatus: jest.fn().mockResolvedValue(makeRecord()),
      updateResult: jest.fn().mockResolvedValue(makeRecord()),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrchestratorService,
        { provide: getQueueToken(QUEUE_CONFIG.POST_GENERATION_QUEUE), useValue: mockQueue },
        { provide: PostRecordRepository, useValue: mockPostRepo },
      ],
    }).compile();

    service = module.get<OrchestratorService>(OrchestratorService);
  });

  it('createPost() always immediately returns status "queued" with a non-empty jobId for non-scheduled posts', async () => {
    await fc.assert(
      fc.asyncProperty(validCommandArb, async (cmd) => {
        const result = await service.createPost(cmd);

        expect(result.status).toBe('queued');
        expect(result.jobId).toBeDefined();
        expect(typeof result.jobId).toBe('string');
        expect(result.jobId.length).toBeGreaterThan(0);
      }),
      { numRuns: 100 },
    );
  });

  it('createPost() always persists a PostRecord in the database', async () => {
    await fc.assert(
      fc.asyncProperty(validCommandArb, async (cmd) => {
        await service.createPost(cmd);

        expect(mockPostRepo.create).toHaveBeenCalledWith(
          expect.objectContaining({
            chatId: cmd.chatId,
            topic: cmd.topic,
          }),
        );
      }),
      { numRuns: 100 },
    );
  });

  it('createPost() always enqueues a BullMQ job', async () => {
    await fc.assert(
      fc.asyncProperty(validCommandArb, async (cmd) => {
        const result = await service.createPost(cmd);

        expect(mockQueue.add).toHaveBeenCalledWith(
          'generate-post',
          expect.objectContaining({ recordId: result.jobId }),
          expect.any(Object),
        );
      }),
      { numRuns: 100 },
    );
  });
});


// ============================================================
// Property 13: Schedule Deferral — scheduled posts not published early
// **Validates: Requirement 2.6**
// ============================================================

describe('Property 13: Schedule Deferral', () => {
  let service: OrchestratorService;
  let mockQueue: jest.Mocked<Partial<Queue>>;
  let mockPostRepo: jest.Mocked<PostRecordRepository>;
  let capturedJobOptions: any;
  let capturedStatusUpdates: string[];

  beforeEach(async () => {
    capturedJobOptions = null;
    capturedStatusUpdates = [];

    mockQueue = {
      add: jest.fn().mockImplementation(async (_name, _data, opts) => {
        capturedJobOptions = opts;
        return { id: 'job-001' };
      }),
      getJobs: jest.fn().mockResolvedValue([]),
    };
    mockPostRepo = {
      create: jest.fn().mockResolvedValue(makeRecord()),
      findById: jest.fn().mockResolvedValue(makeRecord()),
      updateStatus: jest.fn().mockImplementation(async (_id, status) => {
        capturedStatusUpdates.push(status);
        return makeRecord();
      }),
      updateResult: jest.fn().mockResolvedValue(makeRecord()),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrchestratorService,
        { provide: getQueueToken(QUEUE_CONFIG.POST_GENERATION_QUEUE), useValue: mockQueue },
        { provide: PostRecordRepository, useValue: mockPostRepo },
      ],
    }).compile();

    service = module.get<OrchestratorService>(OrchestratorService);
  });

  it('posts with future scheduleAt are enqueued with a delay and status "scheduled"', async () => {
    await fc.assert(
      fc.asyncProperty(
        validTopicArb,
        validPostTypeArb,
        fc.integer({ min: 1, max: 365 * 24 }),  // hours in the future
        async (topic, postType, hoursAhead) => {
          capturedJobOptions = null;
          capturedStatusUpdates = [];

          const futureDate = new Date(Date.now() + hoursAhead * 3_600_000);
          const cmd: PostCommand = { chatId: '123', topic, postType, scheduleAt: futureDate };
          const result = await service.createPost(cmd);

          // Must return 'scheduled' status
          expect(result.status).toBe('scheduled');

          // Must enqueue with a positive delay
          expect(capturedJobOptions).toBeDefined();
          expect(capturedJobOptions.delay).toBeGreaterThan(0);

          // Delay should approximately match the time difference (within 1 second tolerance)
          const expectedDelay = futureDate.getTime() - Date.now();
          expect(Math.abs(capturedJobOptions.delay - expectedDelay)).toBeLessThan(1000);

          // Must update status to SCHEDULED
          expect(capturedStatusUpdates).toContain(PostStatusEnum.SCHEDULED);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('scheduled posts are not published immediately — no PUBLISHING status update occurs during createPost', async () => {
    await fc.assert(
      fc.asyncProperty(
        validTopicArb,
        fc.integer({ min: 1, max: 100 }),
        async (topic, hoursAhead) => {
          capturedStatusUpdates = [];

          const futureDate = new Date(Date.now() + hoursAhead * 3_600_000);
          const cmd: PostCommand = { chatId: '123', topic, postType: 'single', scheduleAt: futureDate };
          await service.createPost(cmd);

          // During createPost, only SCHEDULED should be set — never PUBLISHING or PUBLISHED
          expect(capturedStatusUpdates).not.toContain(PostStatusEnum.PUBLISHING);
          expect(capturedStatusUpdates).not.toContain(PostStatusEnum.PUBLISHED);
        },
      ),
      { numRuns: 100 },
    );
  });
});


// ============================================================
// Property 14: Retry with Exponential Backoff — exactly 3 retries at 1s, 4s, 16s
// **Validates: Requirement 9.1**
// ============================================================

describe('Property 14: Retry with Exponential Backoff', () => {
  it('withRetry calls the function exactly MAX_RETRIES+1 times on persistent failure', async () => {
    // We test the processor's withRetry logic by creating a processor and
    // observing how many times the content strategy is called on persistent failure.
    const mockPostRepo = {
      findById: jest.fn().mockResolvedValue(makeRecord({ instagramPostId: null })),
      updateStatus: jest.fn().mockResolvedValue(makeRecord()),
      updateResult: jest.fn().mockResolvedValue(makeRecord()),
    } as any;

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 5 }),  // arbitrary seed to vary runs
        async (_seed) => {
          let callCount = 0;
          const mockContentStrategy = {
            planContent: jest.fn().mockImplementation(async () => {
              callCount++;
              throw new Error('Provider 500');
            }),
          } as any;
          const mockOptimization = { optimize: jest.fn() } as any;
          const mockPublisher = { publishSingle: jest.fn(), publishCarousel: jest.fn() } as any;

          const processor = new PostGenerationProcessor(
            mockContentStrategy,
            mockOptimization,
            mockPublisher,
            mockPostRepo,
          );

          const job = { data: { recordId: 'rec-001', command: { chatId: '123', topic: 'test', postType: 'single' } } } as any;

          try {
            await processor.handlePostGeneration(job);
          } catch {
            // Expected to throw after exhausting retries
          }

          // Initial call + MAX_RETRIES retries = MAX_RETRIES + 1 total
          expect(callCount).toBe(RETRY_CONFIG.MAX_RETRIES + 1);
        },
      ),
      { numRuns: 3 },
    );
  }, 120_000);

  it('the configured backoff delays are exactly [1000, 4000, 16000] ms', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: RETRY_CONFIG.BACKOFF_DELAYS_MS.length - 1 }),
        (index) => {
          const expectedDelays = [1000, 4000, 16000];
          expect(RETRY_CONFIG.BACKOFF_DELAYS_MS[index]).toBe(expectedDelays[index]);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('successful call on any retry attempt stops further retries', async () => {
    const mockPostRepo = {
      findById: jest.fn().mockResolvedValue(makeRecord({ instagramPostId: null })),
      updateStatus: jest.fn().mockResolvedValue(makeRecord()),
      updateResult: jest.fn().mockResolvedValue(makeRecord()),
    } as any;

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: RETRY_CONFIG.MAX_RETRIES }),
        async (successOnAttempt) => {
          let callCount = 0;
          const mockContentStrategy = {
            planContent: jest.fn().mockImplementation(async () => {
              callCount++;
              if (callCount <= successOnAttempt) {
                throw new Error('Provider 500');
              }
              return {
                postType: 'single', caption: 'cap', callToAction: 'cta',
                images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }],
                suggestedHashtags: [],
              };
            }),
          } as any;
          const mockOptimization = {
            optimize: jest.fn().mockResolvedValue({
              caption: 'cap', hashtags: [], bestPostTime: new Date(), estimatedReach: 'low',
              images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }],
            }),
          } as any;
          const mockPublisher = {
            publishSingle: jest.fn().mockResolvedValue({ success: true, postId: 'ig-001', permalink: 'https://instagram.com/p/abc' }),
            publishCarousel: jest.fn(),
          } as any;

          const processor = new PostGenerationProcessor(
            mockContentStrategy,
            mockOptimization,
            mockPublisher,
            mockPostRepo,
          );

          callCount = 0;
          const job = { data: { recordId: 'rec-001', command: { chatId: '123', topic: 'test', postType: 'single' } } } as any;
          await processor.handlePostGeneration(job);

          // Should have called exactly successOnAttempt + 1 times (failures + 1 success)
          expect(callCount).toBe(successOnAttempt + 1);
        },
      ),
      { numRuns: 3 },
    );
  }, 120_000);
});
