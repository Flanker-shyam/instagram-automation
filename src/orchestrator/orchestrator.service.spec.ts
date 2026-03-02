import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bull';
import { Queue, Job } from 'bull';
import { OrchestratorService } from './orchestrator.service';
import { PostRecordRepository } from '../database/post-record.repository';
import { PostCommand } from '../common/types';
import {
  PostStatusEnum,
  QUEUE_CONFIG,
  TOPIC_MAX_LENGTH,
  RETRY_CONFIG,
} from '../common/constants';
import { PostRecord } from '../common/entities/post-record.entity';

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

function makeCommand(overrides: Partial<PostCommand> = {}): PostCommand {
  return {
    chatId: '123',
    topic: 'AI trends in 2025',
    postType: 'single',
    ...overrides,
  };
}

describe('OrchestratorService', () => {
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

  // -------------------------------------------------------
  // Pipeline stages execute in order (generate → optimize → publish)
  // -------------------------------------------------------
  describe('pipeline stages', () => {
    it('should create a record and enqueue a job for immediate posts', async () => {
      const cmd = makeCommand();
      const result = await service.createPost(cmd);

      expect(mockPostRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          chatId: '123',
          topic: 'AI trends in 2025',
          postType: 'single',
        }),
      );
      expect(mockQueue.add).toHaveBeenCalledWith(
        'generate-post',
        expect.objectContaining({ recordId: 'rec-001', command: cmd }),
        expect.any(Object),
      );
      expect(result.status).toBe('queued');
      expect(result.jobId).toBe('rec-001');
    });

    it('should resolve auto postType to single when creating record', async () => {
      const cmd = makeCommand({ postType: 'auto' });
      await service.createPost(cmd);

      expect(mockPostRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ postType: 'single' }),
      );
    });

    it('should enqueue with delay for scheduled posts', async () => {
      const futureDate = new Date(Date.now() + 60_000);
      const cmd = makeCommand({ scheduleAt: futureDate });
      await service.createPost(cmd);

      expect(mockQueue.add).toHaveBeenCalledWith(
        'generate-post',
        expect.any(Object),
        expect.objectContaining({ delay: expect.any(Number) }),
      );
      expect(mockPostRepo.updateStatus).toHaveBeenCalledWith('rec-001', PostStatusEnum.SCHEDULED);
    });

    it('should return scheduled status for scheduled posts', async () => {
      const futureDate = new Date(Date.now() + 60_000);
      const cmd = makeCommand({ scheduleAt: futureDate });
      const result = await service.createPost(cmd);

      expect(result.status).toBe('scheduled');
    });
  });

  // -------------------------------------------------------
  // Status transitions are forward-only
  // -------------------------------------------------------
  describe('status transitions (getPostStatus)', () => {
    it('should map queued status correctly', async () => {
      mockPostRepo.findById.mockResolvedValue(makeRecord({ status: PostStatusEnum.QUEUED }));
      const status = await service.getPostStatus('rec-001');

      expect(status.stage).toBe('queued');
      expect(status.progress).toBe(0);
    });

    it('should map generating status correctly', async () => {
      mockPostRepo.findById.mockResolvedValue(makeRecord({ status: PostStatusEnum.GENERATING }));
      const status = await service.getPostStatus('rec-001');

      expect(status.stage).toBe('generating_text');
      expect(status.progress).toBe(25);
    });

    it('should map optimizing status correctly', async () => {
      mockPostRepo.findById.mockResolvedValue(makeRecord({ status: PostStatusEnum.OPTIMIZING }));
      const status = await service.getPostStatus('rec-001');

      expect(status.stage).toBe('optimizing');
      expect(status.progress).toBe(50);
    });

    it('should map publishing status correctly', async () => {
      mockPostRepo.findById.mockResolvedValue(makeRecord({ status: PostStatusEnum.PUBLISHING }));
      const status = await service.getPostStatus('rec-001');

      expect(status.stage).toBe('publishing');
      expect(status.progress).toBe(75);
    });

    it('should map published status to done with result', async () => {
      mockPostRepo.findById.mockResolvedValue(
        makeRecord({ status: PostStatusEnum.PUBLISHED, permalink: 'https://instagram.com/p/abc' }),
      );
      const status = await service.getPostStatus('rec-001');

      expect(status.stage).toBe('done');
      expect(status.progress).toBe(100);
      expect(status.result).toBeDefined();
      expect(status.result!.permalink).toBe('https://instagram.com/p/abc');
    });

    it('should map failed status correctly', async () => {
      mockPostRepo.findById.mockResolvedValue(makeRecord({ status: PostStatusEnum.FAILED }));
      const status = await service.getPostStatus('rec-001');

      expect(status.stage).toBe('failed');
      expect(status.progress).toBe(0);
    });

    it('should return failed for non-existent record', async () => {
      mockPostRepo.findById.mockResolvedValue(null);
      const status = await service.getPostStatus('non-existent');

      expect(status.stage).toBe('failed');
      expect(status.progress).toBe(0);
    });
  });

  // -------------------------------------------------------
  // Input validation
  // -------------------------------------------------------
  describe('input validation', () => {
    it('should reject empty topic', async () => {
      const cmd = makeCommand({ topic: '' });
      await expect(service.createPost(cmd)).rejects.toThrow('Topic is required and cannot be empty');
    });

    it('should reject whitespace-only topic', async () => {
      const cmd = makeCommand({ topic: '   ' });
      await expect(service.createPost(cmd)).rejects.toThrow('Topic is required and cannot be empty');
    });

    it('should reject topic exceeding 500 characters', async () => {
      const cmd = makeCommand({ topic: 'A'.repeat(TOPIC_MAX_LENGTH + 1) });
      await expect(service.createPost(cmd)).rejects.toThrow(`Topic must not exceed ${TOPIC_MAX_LENGTH} characters`);
    });

    it('should accept topic at exactly 500 characters', async () => {
      const cmd = makeCommand({ topic: 'A'.repeat(TOPIC_MAX_LENGTH) });
      await expect(service.createPost(cmd)).resolves.toBeDefined();
    });

    it('should reject invalid postType', async () => {
      const cmd = makeCommand({ postType: 'invalid' as any });
      await expect(service.createPost(cmd)).rejects.toThrow('Post type must be');
    });

    it('should accept valid postTypes: single, carousel, auto', async () => {
      for (const postType of ['single', 'carousel', 'auto'] as const) {
        const cmd = makeCommand({ postType });
        await expect(service.createPost(cmd)).resolves.toBeDefined();
      }
    });

    it('should reject scheduleAt in the past', async () => {
      const pastDate = new Date(Date.now() - 60_000);
      const cmd = makeCommand({ scheduleAt: pastDate });
      await expect(service.createPost(cmd)).rejects.toThrow('Scheduled time must be in the future');
    });

    it('should accept scheduleAt in the future', async () => {
      const futureDate = new Date(Date.now() + 60_000);
      const cmd = makeCommand({ scheduleAt: futureDate });
      await expect(service.createPost(cmd)).resolves.toBeDefined();
    });
  });

  // -------------------------------------------------------
  // Cancel post
  // -------------------------------------------------------
  describe('cancelPost', () => {
    it('should cancel a queued post', async () => {
      mockPostRepo.findById.mockResolvedValue(makeRecord({ status: PostStatusEnum.QUEUED }));
      const result = await service.cancelPost('rec-001');

      expect(result).toBe(true);
      expect(mockPostRepo.updateStatus).toHaveBeenCalledWith('rec-001', PostStatusEnum.FAILED, 'Cancelled by user');
    });

    it('should not cancel an already published post', async () => {
      mockPostRepo.findById.mockResolvedValue(makeRecord({ status: PostStatusEnum.PUBLISHED }));
      const result = await service.cancelPost('rec-001');

      expect(result).toBe(false);
    });

    it('should return false for non-existent post', async () => {
      mockPostRepo.findById.mockResolvedValue(null);
      const result = await service.cancelPost('non-existent');

      expect(result).toBe(false);
    });

    it('should remove matching job from queue', async () => {
      const mockJob = { data: { recordId: 'rec-001' }, remove: jest.fn() } as unknown as Job;
      mockQueue.getJobs!.mockResolvedValue([mockJob]);
      mockPostRepo.findById.mockResolvedValue(makeRecord({ status: PostStatusEnum.QUEUED }));

      await service.cancelPost('rec-001');

      expect((mockJob as any).remove).toHaveBeenCalled();
    });
  });
});


// -------------------------------------------------------
// PostGenerationProcessor retry logic tests
// -------------------------------------------------------
import { PostGenerationProcessor } from './post-generation.processor';
import { ContentStrategyService } from '../content-strategy/content-strategy.service';
import { OptimizationService } from '../optimization/optimization.service';
import { InstagramPublisherService } from '../instagram/instagram-publisher.service';

describe('PostGenerationProcessor — retry logic', () => {
  let processor: PostGenerationProcessor;
  let mockContentStrategy: jest.Mocked<ContentStrategyService>;
  let mockOptimization: jest.Mocked<OptimizationService>;
  let mockPublisher: jest.Mocked<InstagramPublisherService>;
  let mockPostRepo: jest.Mocked<PostRecordRepository>;

  beforeEach(() => {
    mockContentStrategy = {
      planContent: jest.fn(),
    } as any;

    mockOptimization = {
      optimize: jest.fn(),
    } as any;

    mockPublisher = {
      publishSingle: jest.fn(),
      publishCarousel: jest.fn(),
    } as any;

    mockPostRepo = {
      create: jest.fn(),
      findById: jest.fn().mockResolvedValue(makeRecord({ instagramPostId: null })),
      updateStatus: jest.fn().mockResolvedValue(makeRecord()),
      updateResult: jest.fn().mockResolvedValue(makeRecord()),
    } as any;

    processor = new PostGenerationProcessor(
      mockContentStrategy,
      mockOptimization,
      mockPublisher,
      mockPostRepo,
    );
  });

  it('should execute pipeline stages in order: generate → optimize → publish', async () => {
    const callOrder: string[] = [];
    mockContentStrategy.planContent.mockImplementation(async () => {
      callOrder.push('generate');
      return { postType: 'single', caption: 'cap', callToAction: 'cta', images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }], suggestedHashtags: [] } as any;
    });
    mockOptimization.optimize.mockImplementation(async () => {
      callOrder.push('optimize');
      return { caption: 'cap', hashtags: [], bestPostTime: new Date(), estimatedReach: 'low', images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }] } as any;
    });
    mockPublisher.publishSingle.mockImplementation(async () => {
      callOrder.push('publish');
      return { success: true, postId: 'ig-001', permalink: 'https://instagram.com/p/abc' };
    });

    const job = { data: { recordId: 'rec-001', command: makeCommand() } } as any;
    await processor.handlePostGeneration(job);

    expect(callOrder).toEqual(['generate', 'optimize', 'publish']);
  });

  it('should update status through generating → optimizing → publishing → published', async () => {
    const statusCalls: string[] = [];
    mockPostRepo.updateStatus.mockImplementation(async (_id, status) => {
      statusCalls.push(status);
      return makeRecord();
    });

    mockContentStrategy.planContent.mockResolvedValue({
      postType: 'single', caption: 'cap', callToAction: 'cta',
      images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }],
      suggestedHashtags: [],
    } as any);
    mockOptimization.optimize.mockResolvedValue({
      caption: 'cap', hashtags: [], bestPostTime: new Date(), estimatedReach: 'low',
      images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }],
    } as any);
    mockPublisher.publishSingle.mockResolvedValue({ success: true, postId: 'ig-001', permalink: 'https://instagram.com/p/abc' });

    const job = { data: { recordId: 'rec-001', command: makeCommand() } } as any;
    await processor.handlePostGeneration(job);

    expect(statusCalls).toEqual([
      PostStatusEnum.GENERATING,
      PostStatusEnum.OPTIMIZING,
      PostStatusEnum.PUBLISHING,
      PostStatusEnum.PUBLISHED,
    ]);
  });

  it('should retry up to 3 times on AI provider failure with exponential backoff', async () => {
    let callCount = 0;
    mockContentStrategy.planContent.mockImplementation(async () => {
      callCount++;
      if (callCount <= RETRY_CONFIG.MAX_RETRIES) {
        throw new Error('AI provider 500 error');
      }
      return {
        postType: 'single', caption: 'cap', callToAction: 'cta',
        images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }],
        suggestedHashtags: [],
      } as any;
    });
    mockOptimization.optimize.mockResolvedValue({
      caption: 'cap', hashtags: [], bestPostTime: new Date(), estimatedReach: 'low',
      images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }],
    } as any);
    mockPublisher.publishSingle.mockResolvedValue({ success: true, postId: 'ig-001', permalink: 'https://instagram.com/p/abc' });

    const job = { data: { recordId: 'rec-001', command: makeCommand() } } as any;
    await processor.handlePostGeneration(job);

    // 3 failures + 1 success = 4 total calls
    expect(callCount).toBe(RETRY_CONFIG.MAX_RETRIES + 1);
  }, 30_000);

  it('should mark post as failed after exhausting all retries', async () => {
    mockContentStrategy.planContent.mockRejectedValue(new Error('AI provider down'));

    const job = { data: { recordId: 'rec-001', command: makeCommand() } } as any;

    await expect(processor.handlePostGeneration(job)).rejects.toThrow('AI provider down');
    expect(mockPostRepo.updateStatus).toHaveBeenCalledWith('rec-001', PostStatusEnum.FAILED, 'AI provider down');
  }, 30_000);

  it('should skip publishing if record already has instagramPostId (idempotency)', async () => {
    mockPostRepo.findById.mockResolvedValue(makeRecord({ instagramPostId: 'existing-ig-id' }));
    mockContentStrategy.planContent.mockResolvedValue({
      postType: 'single', caption: 'cap', callToAction: 'cta',
      images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }],
      suggestedHashtags: [],
    } as any);
    mockOptimization.optimize.mockResolvedValue({
      caption: 'cap', hashtags: [], bestPostTime: new Date(), estimatedReach: 'low',
      images: [{ buffer: Buffer.from('x'), mimeType: 'image/jpeg', width: 1080, height: 1080, altText: '' }],
    } as any);

    const job = { data: { recordId: 'rec-001', command: makeCommand() } } as any;
    await processor.handlePostGeneration(job);

    expect(mockPublisher.publishSingle).not.toHaveBeenCalled();
    expect(mockPublisher.publishCarousel).not.toHaveBeenCalled();
  });
});
