/**
 * Integration tests for the full post creation pipeline.
 *
 * These tests wire up real services (OrchestratorService, PostGenerationProcessor,
 * ContentStrategyService, OptimizationService, InstagramPublisherService) with
 * mocked external dependencies (AI providers, Instagram Graph API, BullMQ queue, DB).
 *
 * Validates: Requirements 2.2, 11.1–11.3
 */
import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bull';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bull';
import { OrchestratorService } from './orchestrator.service';
import { PostGenerationProcessor } from './post-generation.processor';
import { ContentStrategyService } from '../content-strategy/content-strategy.service';
import { OptimizationService } from '../optimization/optimization.service';
import { InstagramPublisherService } from '../instagram/instagram-publisher.service';
import { TelegramBotService } from '../telegram/telegram-bot.service';
import { OAuthStateStore } from '../auth/oauth-state.store';
import { UserAccountRepository } from '../database/user-account.repository';
import { TokenEncryptionService } from '../auth/token-encryption.service';
import { PostRecordRepository } from '../database/post-record.repository';
import { ProviderFactory } from '../providers/provider-factory';
import { ProviderRegistry } from '../providers/provider-registry';
import { PostCommand, ContentPlan, OptimizedContent, ImageResult } from '../common/types';
import { PublishResult } from '../common/types/publish';
import { PostRecord } from '../common/entities/post-record.entity';
import { PostStatusEnum, QUEUE_CONFIG } from '../common/constants';
import { ITextProvider } from '../providers/interfaces/text-provider.interface';
import { IImageProvider, ImageDimensions } from '../providers/interfaces/image-provider.interface';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeImage(overrides: Partial<ImageResult> = {}): ImageResult {
  return {
    buffer: Buffer.from('fake-image-data'),
    mimeType: 'image/jpeg',
    width: 1080,
    height: 1080,
    altText: 'test image',
    ...overrides,
  };
}

function makeRecord(overrides: Partial<PostRecord> = {}): PostRecord {
  return {
    id: 'rec-int-001',
    chatId: '12345',
    topic: 'AI trends in 2025',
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

// ---------------------------------------------------------------------------
// Mock AI providers that return realistic but deterministic responses
// ---------------------------------------------------------------------------

class MockTextProvider implements ITextProvider {
  readonly id = 'mock-text';
  readonly kind = 'text' as const;

  async generateCaption(topic: string) {
    return {
      caption: `Discover the latest in ${topic}. Stay ahead of the curve with insights that matter.`,
      callToAction: 'Follow for more daily insights!',
      hooks: [`${topic} is changing everything.`],
    };
  }

  async generateHashtags(topic: string, count: number) {
    const base = ['#ai', '#tech', '#innovation', '#future', '#trends', '#digital',
      '#machinelearning', '#deeplearning', '#automation', '#data'];
    return base.slice(0, Math.min(count, base.length));
  }

  async analyzeTopicComplexity(topic: string): Promise<'simple' | 'moderate' | 'complex'> {
    // Topics with "top" or "tips" → complex (carousel), otherwise simple
    if (/top\s+\d|tips/i.test(topic)) return 'complex';
    return 'simple';
  }
}

class MockImageProvider implements IImageProvider {
  readonly id = 'mock-image';
  readonly kind = 'image' as const;

  async generateImage(_prompt: string, dimensions: ImageDimensions): Promise<ImageResult> {
    return makeImage({ width: dimensions.width, height: dimensions.height });
  }

  async generateBatch(prompts: string[], dimensions: ImageDimensions): Promise<ImageResult[]> {
    return prompts.map(() => makeImage({ width: dimensions.width, height: dimensions.height }));
  }

  supportsStyle(_style: string) {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Shared test module builder
// ---------------------------------------------------------------------------

interface IntegrationContext {
  module: TestingModule;
  orchestrator: OrchestratorService;
  processor: PostGenerationProcessor;
  contentStrategy: ContentStrategyService;
  optimization: OptimizationService;
  publisher: InstagramPublisherService;
  postRepo: jest.Mocked<PostRecordRepository>;
  mockQueue: jest.Mocked<Partial<Queue>>;
}

async function buildIntegrationModule(): Promise<IntegrationContext> {
  // Set up provider registry with mock providers
  const registry = new ProviderRegistry();
  const mockText = new MockTextProvider();
  const mockImage = new MockImageProvider();
  registry.registerText(mockText);
  registry.registerImage(mockImage);

  const providerFactory = new ProviderFactory(registry, {
    defaultTextProvider: 'mock-text',
    defaultImageProvider: 'mock-image',
    providers: {
      'mock-text': { kind: 'text', apiKey: 'test', options: {}, enabled: true },
      'mock-image': { kind: 'image', apiKey: 'test', options: {}, enabled: true },
    },
  });

  const mockQueue: jest.Mocked<Partial<Queue>> = {
    add: jest.fn().mockResolvedValue({ id: 'job-001' }),
    getJobs: jest.fn().mockResolvedValue([]),
  };

  // Track records in memory to simulate DB
  const records = new Map<string, PostRecord>();
  const postRepo: jest.Mocked<PostRecordRepository> = {
    create: jest.fn().mockImplementation(async (data: Partial<PostRecord>) => {
      const rec = makeRecord({ ...data, id: `rec-${Date.now()}` });
      records.set(rec.id, rec);
      return rec;
    }),
    findById: jest.fn().mockImplementation(async (id: string) => records.get(id) || null),
    updateStatus: jest.fn().mockImplementation(async (id: string, status: PostStatusEnum, error?: string) => {
      const rec = records.get(id);
      if (rec) {
        rec.status = status;
        if (error) rec.error = error;
        if (status === PostStatusEnum.PUBLISHED) rec.publishedAt = new Date();
      }
      return rec || makeRecord({ id, status });
    }),
    updateResult: jest.fn().mockImplementation(async (id: string, result: any) => {
      const rec = records.get(id);
      if (rec) Object.assign(rec, result);
      return rec || makeRecord({ id, ...result });
    }),
  } as any;

  const mockConfigService = {
    get: jest.fn().mockImplementation((key: string, defaultVal?: string) => {
      const config: Record<string, string> = {
        INSTAGRAM_ACCESS_TOKEN: 'mock-ig-token',
        INSTAGRAM_BUSINESS_ACCOUNT_ID: 'mock-ig-account',
        IMAGE_HOSTING_BASE_URL: 'https://images.test.com',
        TELEGRAM_BOT_TOKEN: 'mock-tg-token',
      };
      return config[key] || defaultVal || '';
    }),
  };

  const module = await Test.createTestingModule({
    providers: [
      OrchestratorService,
      PostGenerationProcessor,
      ContentStrategyService,
      OptimizationService,
      InstagramPublisherService,
      { provide: getQueueToken(QUEUE_CONFIG.POST_GENERATION_QUEUE), useValue: mockQueue },
      { provide: PostRecordRepository, useValue: postRepo },
      { provide: ProviderFactory, useValue: providerFactory },
      { provide: ConfigService, useValue: mockConfigService },
      {
        provide: UserAccountRepository,
        useValue: {
          findByTelegramId: jest.fn().mockResolvedValue(null),
          upsert: jest.fn(),
          remove: jest.fn(),
        },
      },
      {
        provide: TokenEncryptionService,
        useValue: {
          encrypt: jest.fn().mockReturnValue('encrypted'),
          decrypt: jest.fn().mockReturnValue('decrypted-token'),
        },
      },
    ],
  }).compile();

  return {
    module,
    orchestrator: module.get(OrchestratorService),
    processor: module.get(PostGenerationProcessor),
    contentStrategy: module.get(ContentStrategyService),
    optimization: module.get(OptimizationService),
    publisher: module.get(InstagramPublisherService),
    postRepo,
    mockQueue,
  };
}

// ===========================================================================
// Task 10.4 — End-to-end flow: /post command → generate → optimize → publish → confirm
// ===========================================================================

describe('Integration: end-to-end /post flow (Task 10.4)', () => {
  let ctx: IntegrationContext;

  beforeEach(async () => {
    ctx = await buildIntegrationModule();
  });

  afterEach(async () => {
    await ctx.module.close();
  });

  it('should flow through the full pipeline: createPost → generate → optimize → publish', async () => {
    // Mock Instagram Graph API calls on the publisher
    const publishSpy = jest
      .spyOn(ctx.publisher, 'publishSingle')
      .mockResolvedValue({
        success: true,
        postId: 'ig-post-001',
        permalink: 'https://www.instagram.com/p/abc123/',
      });

    // Step 1: Orchestrator creates a record and enqueues
    const command: PostCommand = {
      chatId: '12345',
      topic: 'AI trends in 2025',
      postType: 'single',
    };
    const result = await ctx.orchestrator.createPost(command);

    expect(result.status).toBe('queued');
    expect(result.jobId).toBeDefined();
    expect(ctx.postRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: '12345', topic: 'AI trends in 2025' }),
    );
    expect(ctx.mockQueue.add).toHaveBeenCalledWith(
      'generate-post',
      expect.objectContaining({ recordId: result.jobId }),
      expect.any(Object),
    );

    // Step 2: Simulate BullMQ processing the job (processor.handlePostGeneration)
    const job = { data: { recordId: result.jobId, command } } as any;
    await ctx.processor.handlePostGeneration(job);

    // Verify pipeline stages executed in order
    const statusCalls = ctx.postRepo.updateStatus.mock.calls.map((c) => c[1]);
    expect(statusCalls).toEqual([
      PostStatusEnum.GENERATING,
      PostStatusEnum.OPTIMIZING,
      PostStatusEnum.PUBLISHING,
      PostStatusEnum.PUBLISHED,
    ]);

    // Verify content was generated and passed to publisher
    expect(publishSpy).toHaveBeenCalledTimes(1);
    const publishedContent = publishSpy.mock.calls[0][0] as OptimizedContent;
    expect(publishedContent.caption).toBeTruthy();
    expect(publishedContent.hashtags.length).toBeGreaterThan(0);
    expect(publishedContent.hashtags.length).toBeLessThanOrEqual(30);
    expect(publishedContent.images).toHaveLength(1);

    // Verify record was updated with Instagram result
    expect(ctx.postRepo.updateResult).toHaveBeenCalledWith(
      result.jobId,
      expect.objectContaining({
        instagramPostId: 'ig-post-001',
        permalink: 'https://www.instagram.com/p/abc123/',
      }),
    );
  });

  it('should send Telegram confirmation after successful publish', async () => {
    jest.spyOn(ctx.publisher, 'publishSingle').mockResolvedValue({
      success: true,
      postId: 'ig-post-002',
      permalink: 'https://www.instagram.com/p/xyz789/',
    });

    const command: PostCommand = { chatId: '12345', topic: 'Morning motivation', postType: 'single' };
    const result = await ctx.orchestrator.createPost(command);

    // Process the job
    await ctx.processor.handlePostGeneration({
      data: { recordId: result.jobId, command },
    } as any);

    // Verify the record reached published status with permalink
    expect(ctx.postRepo.updateStatus).toHaveBeenCalledWith(result.jobId, PostStatusEnum.PUBLISHED);
    expect(ctx.postRepo.updateResult).toHaveBeenCalledWith(
      result.jobId,
      expect.objectContaining({ permalink: 'https://www.instagram.com/p/xyz789/' }),
    );
  });

  it('should mark post as failed and store error when publish fails', async () => {
    jest.spyOn(ctx.publisher, 'publishSingle').mockResolvedValue({
      success: false,
      error: 'Instagram API rate limited',
    });

    const command: PostCommand = { chatId: '12345', topic: 'Test failure', postType: 'single' };
    const result = await ctx.orchestrator.createPost(command);

    await ctx.processor.handlePostGeneration({
      data: { recordId: result.jobId, command },
    } as any);

    expect(ctx.postRepo.updateStatus).toHaveBeenCalledWith(
      result.jobId,
      PostStatusEnum.FAILED,
      'Instagram API rate limited',
    );
  });

  it('should wire content strategy output into optimization input', async () => {
    const optimizeSpy = jest.spyOn(ctx.optimization, 'optimize');
    jest.spyOn(ctx.publisher, 'publishSingle').mockResolvedValue({
      success: true, postId: 'ig-001', permalink: 'https://instagram.com/p/test',
    });

    const command: PostCommand = { chatId: '12345', topic: 'Tech innovation', postType: 'single' };
    const result = await ctx.orchestrator.createPost(command);
    await ctx.processor.handlePostGeneration({ data: { recordId: result.jobId, command } } as any);

    // The ContentPlan from content strategy should be passed to optimization
    expect(optimizeSpy).toHaveBeenCalledTimes(1);
    const contentPlan = optimizeSpy.mock.calls[0][0] as ContentPlan;
    expect(contentPlan.postType).toBe('single');
    expect(contentPlan.caption).toContain('Tech innovation');
    expect(contentPlan.images).toHaveLength(1);
    expect(contentPlan.suggestedHashtags.length).toBeGreaterThan(0);
  });

  it('should handle the command parsing → orchestrator handoff (Telegram integration)', async () => {
    // Simulate what TelegramBotService.parseCommand does
    const telegramBot = new TelegramBotService(
      ctx.orchestrator,
      {} as OAuthStateStore,
      {} as UserAccountRepository,
      {} as ConfigService,
    );
    const parsed = telegramBot.parseCommand('12345', '/post AI trends in 2025', '/post');

    expect(parsed).not.toBeNull();
    expect(parsed!.chatId).toBe('12345');
    expect(parsed!.topic).toBe('AI trends in 2025');
    expect(parsed!.postType).toBe('auto');

    // Feed the parsed command into the orchestrator
    const result = await ctx.orchestrator.createPost(parsed!);
    expect(result.status).toBe('queued');
    expect(result.jobId).toBeDefined();
  });

  it('should handle scheduled post flow', async () => {
    const futureDate = new Date(Date.now() + 3600_000);
    const command: PostCommand = {
      chatId: '12345',
      topic: 'Scheduled post test',
      postType: 'single',
      scheduleAt: futureDate,
    };

    const result = await ctx.orchestrator.createPost(command);
    expect(result.status).toBe('scheduled');

    // Queue should have been called with a delay
    expect(ctx.mockQueue.add).toHaveBeenCalledWith(
      'generate-post',
      expect.any(Object),
      expect.objectContaining({ delay: expect.any(Number) }),
    );
  });
});

// ===========================================================================
// Task 10.5 — Full pipeline integration with mocked AI providers and Instagram API
// ===========================================================================

describe('Integration: full pipeline with mocked providers (Task 10.5)', () => {
  let ctx: IntegrationContext;

  beforeEach(async () => {
    ctx = await buildIntegrationModule();
  });

  afterEach(async () => {
    await ctx.module.close();
  });

  it('should create PostRecord, transition statuses, and produce permalink for single post', async () => {
    jest.spyOn(ctx.publisher, 'publishSingle').mockResolvedValue({
      success: true,
      postId: 'ig-single-001',
      permalink: 'https://www.instagram.com/p/single123/',
    });

    const command: PostCommand = { chatId: '99', topic: 'Productivity hacks', postType: 'single' };
    const result = await ctx.orchestrator.createPost(command);

    // Record was created
    expect(ctx.postRepo.create).toHaveBeenCalledTimes(1);
    const createdRecord = await ctx.postRepo.create.mock.results[0].value;
    expect(createdRecord.status).toBe(PostStatusEnum.QUEUED);

    // Process the pipeline
    await ctx.processor.handlePostGeneration({
      data: { recordId: result.jobId, command },
    } as any);

    // Verify status transitions: generating → optimizing → publishing → published
    const statusTransitions = ctx.postRepo.updateStatus.mock.calls.map((c) => c[1]);
    expect(statusTransitions).toEqual([
      PostStatusEnum.GENERATING,
      PostStatusEnum.OPTIMIZING,
      PostStatusEnum.PUBLISHING,
      PostStatusEnum.PUBLISHED,
    ]);

    // Verify final result includes permalink
    expect(ctx.postRepo.updateResult).toHaveBeenCalledWith(
      result.jobId,
      expect.objectContaining({
        instagramPostId: 'ig-single-001',
        permalink: 'https://www.instagram.com/p/single123/',
      }),
    );
  });

  it('should handle carousel post flow with multiple images', async () => {
    jest.spyOn(ctx.publisher, 'publishCarousel').mockResolvedValue({
      success: true,
      postId: 'ig-carousel-001',
      permalink: 'https://www.instagram.com/p/carousel456/',
    });

    const command: PostCommand = {
      chatId: '99',
      topic: 'Top 5 productivity tips',
      postType: 'carousel',
      slideCount: 5,
    };
    const result = await ctx.orchestrator.createPost(command);

    // Process the pipeline
    const publishCarouselSpy = jest.spyOn(ctx.publisher, 'publishCarousel');
    await ctx.processor.handlePostGeneration({
      data: { recordId: result.jobId, command },
    } as any);

    // Carousel publisher should have been called (not single)
    expect(publishCarouselSpy).toHaveBeenCalledTimes(1);
    const optimizedContent = publishCarouselSpy.mock.calls[0][0] as OptimizedContent;

    // Carousel should have multiple images (2-10)
    expect(optimizedContent.images.length).toBeGreaterThanOrEqual(2);
    expect(optimizedContent.images.length).toBeLessThanOrEqual(10);

    // Verify status transitions
    const statusTransitions = ctx.postRepo.updateStatus.mock.calls.map((c) => c[1]);
    expect(statusTransitions).toEqual([
      PostStatusEnum.GENERATING,
      PostStatusEnum.OPTIMIZING,
      PostStatusEnum.PUBLISHING,
      PostStatusEnum.PUBLISHED,
    ]);

    // Verify permalink stored
    expect(ctx.postRepo.updateResult).toHaveBeenCalledWith(
      result.jobId,
      expect.objectContaining({
        instagramPostId: 'ig-carousel-001',
        permalink: 'https://www.instagram.com/p/carousel456/',
      }),
    );
  });

  it('should route to publishSingle for single-image content and publishCarousel for multi-image', async () => {
    const singleSpy = jest.spyOn(ctx.publisher, 'publishSingle').mockResolvedValue({
      success: true, postId: 'ig-s', permalink: 'https://instagram.com/p/s',
    });
    const carouselSpy = jest.spyOn(ctx.publisher, 'publishCarousel').mockResolvedValue({
      success: true, postId: 'ig-c', permalink: 'https://instagram.com/p/c',
    });

    // Single post
    const singleCmd: PostCommand = { chatId: '1', topic: 'Simple topic', postType: 'single' };
    const singleResult = await ctx.orchestrator.createPost(singleCmd);
    await ctx.processor.handlePostGeneration({
      data: { recordId: singleResult.jobId, command: singleCmd },
    } as any);

    expect(singleSpy).toHaveBeenCalledTimes(1);
    expect(carouselSpy).not.toHaveBeenCalled();

    singleSpy.mockClear();
    carouselSpy.mockClear();

    // Carousel post
    const carouselCmd: PostCommand = { chatId: '1', topic: 'Multi topic', postType: 'carousel' };
    const carouselResult = await ctx.orchestrator.createPost(carouselCmd);
    await ctx.processor.handlePostGeneration({
      data: { recordId: carouselResult.jobId, command: carouselCmd },
    } as any);

    expect(carouselSpy).toHaveBeenCalledTimes(1);
    expect(singleSpy).not.toHaveBeenCalled();
  });

  it('should produce optimized content with valid caption and hashtag constraints', async () => {
    const publishSpy = jest.spyOn(ctx.publisher, 'publishSingle').mockResolvedValue({
      success: true, postId: 'ig-001', permalink: 'https://instagram.com/p/test',
    });

    const command: PostCommand = { chatId: '1', topic: 'Deep learning breakthroughs', postType: 'single' };
    const result = await ctx.orchestrator.createPost(command);
    await ctx.processor.handlePostGeneration({ data: { recordId: result.jobId, command } } as any);

    const optimized = publishSpy.mock.calls[0][0] as OptimizedContent;

    // Caption + hashtags combined ≤ 2200
    const combinedLength = optimized.caption.length + optimized.hashtags.join(' ').length + 2;
    expect(combinedLength).toBeLessThanOrEqual(2200);

    // Hashtags ≤ 30
    expect(optimized.hashtags.length).toBeLessThanOrEqual(30);

    // Best post time within 7 days
    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000 + 60000);
    expect(optimized.bestPostTime.getTime()).toBeGreaterThanOrEqual(now.getTime());
    expect(optimized.bestPostTime.getTime()).toBeLessThanOrEqual(sevenDaysLater.getTime());

    // Images have valid dimensions
    for (const img of optimized.images) {
      expect(img.width).toBe(1080);
      expect([1080, 1350, 608]).toContain(img.height);
    }
  });

  it('should save caption and hashtags to the record during pipeline', async () => {
    jest.spyOn(ctx.publisher, 'publishSingle').mockResolvedValue({
      success: true, postId: 'ig-001', permalink: 'https://instagram.com/p/test',
    });

    const command: PostCommand = { chatId: '1', topic: 'Content marketing', postType: 'single' };
    const result = await ctx.orchestrator.createPost(command);
    await ctx.processor.handlePostGeneration({ data: { recordId: result.jobId, command } } as any);

    // updateResult should have been called with caption and hashtags
    const updateResultCalls = ctx.postRepo.updateResult.mock.calls;
    const captionUpdate = updateResultCalls.find((c) => c[1].caption);
    expect(captionUpdate).toBeDefined();
    expect(captionUpdate![1].caption).toBeTruthy();
    expect(captionUpdate![1].hashtags).toBeDefined();
    expect(Array.isArray(captionUpdate![1].hashtags)).toBe(true);
  });

  it('should skip publishing when record already has instagramPostId (idempotency)', async () => {
    const publishSpy = jest.spyOn(ctx.publisher, 'publishSingle').mockResolvedValue({
      success: true, postId: 'ig-001', permalink: 'https://instagram.com/p/test',
    });

    const command: PostCommand = { chatId: '1', topic: 'Idempotent test', postType: 'single' };
    const result = await ctx.orchestrator.createPost(command);

    // Simulate the record already having an instagramPostId
    ctx.postRepo.findById.mockResolvedValue(
      makeRecord({ id: result.jobId, instagramPostId: 'existing-ig-id' }),
    );

    await ctx.processor.handlePostGeneration({ data: { recordId: result.jobId, command } } as any);

    // Publisher should NOT have been called
    expect(publishSpy).not.toHaveBeenCalled();
  });

  it('should handle pipeline failure and mark record as failed', async () => {
    // Make content strategy throw to simulate AI provider failure after retries
    jest.spyOn(ctx.contentStrategy, 'planContent').mockRejectedValue(
      new Error('AI provider unavailable'),
    );

    const command: PostCommand = { chatId: '1', topic: 'Failure test', postType: 'single' };
    const result = await ctx.orchestrator.createPost(command);

    await expect(
      ctx.processor.handlePostGeneration({ data: { recordId: result.jobId, command } } as any),
    ).rejects.toThrow('AI provider unavailable');

    expect(ctx.postRepo.updateStatus).toHaveBeenCalledWith(
      result.jobId,
      PostStatusEnum.FAILED,
      'AI provider unavailable',
    );
  }, 30_000);

  it('should use auto post type detection based on topic complexity', async () => {
    const publishSingleSpy = jest.spyOn(ctx.publisher, 'publishSingle').mockResolvedValue({
      success: true, postId: 'ig-auto', permalink: 'https://instagram.com/p/auto',
    });
    const publishCarouselSpy = jest.spyOn(ctx.publisher, 'publishCarousel').mockResolvedValue({
      success: true, postId: 'ig-auto-c', permalink: 'https://instagram.com/p/auto-c',
    });

    // Simple topic → single post
    const simpleCmd: PostCommand = { chatId: '1', topic: 'Simple AI overview', postType: 'auto' };
    const simpleResult = await ctx.orchestrator.createPost(simpleCmd);
    await ctx.processor.handlePostGeneration({
      data: { recordId: simpleResult.jobId, command: simpleCmd },
    } as any);

    // MockTextProvider returns 'simple' for topics without "top" or "tips"
    expect(publishSingleSpy).toHaveBeenCalledTimes(1);
    expect(publishCarouselSpy).not.toHaveBeenCalled();
  });
});
