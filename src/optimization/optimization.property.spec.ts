import * as fc from 'fast-check';
import { OptimizationService } from './optimization.service';
import { ProviderFactory } from '../providers/provider-factory';
import { ITextProvider } from '../providers/interfaces/text-provider.interface';
import { ContentPlan, ImageResult } from '../common/types';
import { INSTAGRAM_LIMITS } from '../common/constants';

// --- Helpers ---

function makeImageResult(): ImageResult {
  return {
    buffer: Buffer.from('fake-image-data'),
    mimeType: 'image/jpeg',
    width: 1080,
    height: 1080,
    altText: 'test image',
  };
}

function buildMockTextProvider(hashtagCount: number): jest.Mocked<ITextProvider> {
  const hashtags = Array.from({ length: hashtagCount }, (_, i) => `#tag${i}`);
  return {
    id: 'mock-text',
    kind: 'text',
    generateCaption: jest.fn(),
    generateHashtags: jest.fn().mockResolvedValue(hashtags),
    analyzeTopicComplexity: jest.fn(),
  } as any;
}

function buildService(textProvider: ITextProvider): OptimizationService {
  const mockFactory = {
    getTextProvider: jest.fn().mockReturnValue(textProvider),
  } as unknown as ProviderFactory;
  return new OptimizationService(mockFactory);
}

function makeContentPlan(overrides: Partial<ContentPlan> = {}): ContentPlan {
  return {
    postType: 'single',
    caption: 'Test caption about AI trends',
    callToAction: 'Follow for more!',
    images: [makeImageResult()],
    suggestedHashtags: ['#ai', '#tech', '#trending'],
    ...overrides,
  };
}

// --- Arbitraries ---

/** Non-empty topic string */
const topicArb = fc.stringMatching(/^[A-Za-z0-9 ]{1,100}$/).filter((s) => s.trim().length > 0);

/** Number of hashtags the provider might return (0 to well beyond the limit) */
const hashtagCountArb = fc.integer({ min: 0, max: 100 });

/** Caption length that may exceed Instagram limits */
const captionLengthArb = fc.integer({ min: 1, max: 5000 });

// ============================================================
// Property 4: Hashtag Limit — always ≤ 30
// **Validates: Requirements 4.1, 4.5, 7.3**
// ============================================================

describe('Property 4: Hashtag Limit — always ≤ 30', () => {
  it('optimize() never returns more than 30 hashtags regardless of provider output', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, hashtagCountArb, async (topic, hashtagCount) => {
        const textProvider = buildMockTextProvider(hashtagCount);
        const service = buildService(textProvider);
        const plan = makeContentPlan({
          caption: topic,
          suggestedHashtags: Array.from({ length: hashtagCount }, (_, i) => `#s${i}`),
        });

        const result = await service.optimize(plan);

        expect(result.hashtags.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_HASHTAGS);
      }),
      { numRuns: 100 },
    );
  });

  it('researchHashtags() total across categories never exceeds the requested count', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, hashtagCountArb, async (topic, hashtagCount) => {
        const textProvider = buildMockTextProvider(hashtagCount);
        const service = buildService(textProvider);

        const hashtagSet = await service.researchHashtags(topic, INSTAGRAM_LIMITS.MAX_HASHTAGS);

        const total =
          hashtagSet.trending.length +
          hashtagSet.primary.length +
          hashtagSet.secondary.length;
        expect(total).toBeLessThanOrEqual(Math.max(hashtagCount, 0));
      }),
      { numRuns: 100 },
    );
  });
});

// ============================================================
// Property 11: Best Post Time Within 7 Days
// **Validates: Requirement 4.4**
// ============================================================

describe('Property 11: Best Post Time Within 7 Days', () => {
  it('getBestPostTime() always returns a date within the next 7 days', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('UTC', 'America/New_York', 'Europe/London', 'Asia/Tokyo'),
        async (timezone) => {
          const textProvider = buildMockTextProvider(5);
          const service = buildService(textProvider);

          const now = new Date();
          const bestTime = await service.getBestPostTime(timezone);
          const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

          expect(bestTime.getTime()).toBeGreaterThan(now.getTime());
          expect(bestTime.getTime()).toBeLessThanOrEqual(sevenDaysLater.getTime());
        },
      ),
      { numRuns: 100 },
    );
  });

  it('optimize() bestPostTime is always within the next 7 days', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, async (topic) => {
        const textProvider = buildMockTextProvider(10);
        const service = buildService(textProvider);
        const plan = makeContentPlan({ caption: topic });

        const now = new Date();
        const result = await service.optimize(plan);
        const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

        expect(result.bestPostTime.getTime()).toBeGreaterThan(now.getTime());
        expect(result.bestPostTime.getTime()).toBeLessThanOrEqual(sevenDaysLater.getTime());
      }),
      { numRuns: 100 },
    );
  });
});

// ============================================================
// Property 3: Caption + Hashtags Length ≤ 2200
// **Validates: Requirements 3.4, 4.3, 7.4**
// ============================================================

describe('Property 3: Caption + Hashtags Length ≤ 2200', () => {
  it('optimize() combined caption + hashtags never exceeds 2200 characters', async () => {
    await fc.assert(
      fc.asyncProperty(captionLengthArb, hashtagCountArb, async (captionLen, hashtagCount) => {
        const caption = 'A'.repeat(captionLen);
        const textProvider = buildMockTextProvider(hashtagCount);
        const service = buildService(textProvider);
        const plan = makeContentPlan({ caption });

        const result = await service.optimize(plan);

        const hashtagStr = result.hashtags.join(' ');
        const combined = result.caption.length + hashtagStr.length + 4; // 4 for "\n\n" separators
        expect(combined).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
      }),
      { numRuns: 100 },
    );
  });

  it('optimize() caption is non-empty even when hashtags consume most of the budget', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, async (topic) => {
        // Provider returns 30 long hashtags
        const longHashtags = Array.from({ length: 30 }, (_, i) => `#longhashtagname${i}padding`);
        const textProvider: jest.Mocked<ITextProvider> = {
          id: 'mock-text',
          kind: 'text',
          generateCaption: jest.fn(),
          generateHashtags: jest.fn().mockResolvedValue(longHashtags),
          analyzeTopicComplexity: jest.fn(),
        } as any;
        const service = buildService(textProvider);
        const plan = makeContentPlan({ caption: topic });

        const result = await service.optimize(plan);

        // Caption should have at least some content (min 100 chars or topic length)
        expect(result.caption.length).toBeGreaterThan(0);
      }),
      { numRuns: 100 },
    );
  });
});
