import { OptimizationService } from './optimization.service';
import { ProviderFactory } from '../providers/provider-factory';
import { ITextProvider } from '../providers/interfaces/text-provider.interface';
import { ContentPlan, ImageResult } from '../common/types';
import { INSTAGRAM_LIMITS } from '../common/constants';

// --- Helpers ---

function makeImageResult(overrides: Partial<ImageResult> = {}): ImageResult {
  return {
    buffer: Buffer.from('fake-image-data'),
    mimeType: 'image/jpeg',
    width: 1080,
    height: 1080,
    altText: 'test image',
    ...overrides,
  };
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

function buildMockTextProvider(hashtagCount: number = 9): jest.Mocked<ITextProvider> {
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

// --- Tests ---

describe('OptimizationService', () => {
  describe('hashtag limit enforcement', () => {
    it('should return at most 30 hashtags when provider returns exactly 30', async () => {
      const textProvider = buildMockTextProvider(30);
      const service = buildService(textProvider);
      const plan = makeContentPlan();

      const result = await service.optimize(plan);

      expect(result.hashtags.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_HASHTAGS);
    });

    it('should return at most 30 hashtags when provider returns more than 30', async () => {
      const textProvider = buildMockTextProvider(60);
      const service = buildService(textProvider);
      const plan = makeContentPlan();

      const result = await service.optimize(plan);

      expect(result.hashtags.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_HASHTAGS);
    });

    it('should return fewer hashtags when provider returns fewer than 30', async () => {
      const textProvider = buildMockTextProvider(5);
      const service = buildService(textProvider);
      const plan = makeContentPlan();

      const result = await service.optimize(plan);

      expect(result.hashtags.length).toBeLessThanOrEqual(5);
      expect(result.hashtags.length).toBeGreaterThan(0);
    });

    it('should categorize hashtags via researchHashtags into primary, secondary, trending', async () => {
      const textProvider = buildMockTextProvider(9);
      const service = buildService(textProvider);

      const hashtagSet = await service.researchHashtags('AI trends', 30);

      expect(hashtagSet.trending).toBeDefined();
      expect(hashtagSet.primary).toBeDefined();
      expect(hashtagSet.secondary).toBeDefined();
      const total = hashtagSet.trending.length + hashtagSet.primary.length + hashtagSet.secondary.length;
      expect(total).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_HASHTAGS);
    });
  });

  describe('caption formatting', () => {
    it('should format caption with hook → value → CTA structure', async () => {
      const textProvider = buildMockTextProvider(3);
      const service = buildService(textProvider);
      const plan = makeContentPlan({
        caption: 'AI is transforming the world. Here are the key trends to watch in 2025.',
        callToAction: 'Follow for more!',
      });

      const result = await service.optimize(plan);

      // Caption should contain the hook (first sentence) with emoji
      expect(result.caption).toContain('🔥');
      // Caption should contain the CTA
      expect(result.caption).toContain('👉');
      expect(result.caption).toContain('Follow for more!');
    });

    it('should include default CTA when callToAction is empty', async () => {
      const textProvider = buildMockTextProvider(3);
      const service = buildService(textProvider);
      const plan = makeContentPlan({ callToAction: '' });

      const result = await service.optimize(plan);

      expect(result.caption).toContain('👉');
      expect(result.caption).toContain('Follow for more!');
    });

    it('should add line breaks between sections', async () => {
      const textProvider = buildMockTextProvider(3);
      const service = buildService(textProvider);
      const plan = makeContentPlan({
        caption: 'Hook line here. Body content follows with more details.',
        callToAction: 'Like and share!',
      });

      const result = await service.optimize(plan);

      expect(result.caption).toContain('\n');
    });
  });

  describe('combined caption + hashtags length ≤ 2200', () => {
    it('should keep combined length within 2200 for normal content', async () => {
      const textProvider = buildMockTextProvider(20);
      const service = buildService(textProvider);
      const plan = makeContentPlan({ caption: 'A short caption about tech.' });

      const result = await service.optimize(plan);

      const combined = result.caption + '\n\n' + result.hashtags.join(' ');
      expect(combined.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    });

    it('should trim caption when it would exceed 2200 with hashtags', async () => {
      const longCaption = 'X'.repeat(2100);
      const textProvider = buildMockTextProvider(20);
      const service = buildService(textProvider);
      const plan = makeContentPlan({ caption: longCaption });

      const result = await service.optimize(plan);

      const hashtagStr = result.hashtags.join(' ');
      const combined = result.caption + '\n\n' + hashtagStr;
      expect(combined.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    });

    it('should handle very long caption with many hashtags', async () => {
      const longCaption = 'Y'.repeat(2000);
      const textProvider = buildMockTextProvider(30);
      const service = buildService(textProvider);
      const plan = makeContentPlan({ caption: longCaption });

      const result = await service.optimize(plan);

      const hashtagStr = result.hashtags.join(' ');
      const combined = result.caption + '\n\n' + hashtagStr;
      expect(combined.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    });
  });

  describe('getBestPostTime', () => {
    it('should return a date within the next 7 days', async () => {
      const textProvider = buildMockTextProvider(3);
      const service = buildService(textProvider);

      const bestTime = await service.getBestPostTime();
      const now = new Date();
      const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

      expect(bestTime.getTime()).toBeGreaterThan(now.getTime());
      expect(bestTime.getTime()).toBeLessThanOrEqual(sevenDaysLater.getTime());
    });
  });

  describe('estimatedReach', () => {
    it('should return "high" when 20+ hashtags are selected', async () => {
      const textProvider = buildMockTextProvider(30);
      const service = buildService(textProvider);
      const plan = makeContentPlan();

      const result = await service.optimize(plan);

      if (result.hashtags.length >= 20) {
        expect(result.estimatedReach).toBe('high');
      }
    });

    it('should return "low" when fewer than 10 hashtags', async () => {
      const textProvider = buildMockTextProvider(3);
      const service = buildService(textProvider);
      const plan = makeContentPlan();

      const result = await service.optimize(plan);

      expect(result.estimatedReach).toBe('low');
    });
  });

  describe('optimize preserves images', () => {
    it('should pass through images from the content plan unchanged', async () => {
      const images = [makeImageResult(), makeImageResult()];
      const textProvider = buildMockTextProvider(5);
      const service = buildService(textProvider);
      const plan = makeContentPlan({ images });

      const result = await service.optimize(plan);

      expect(result.images).toBe(images);
    });
  });
});
