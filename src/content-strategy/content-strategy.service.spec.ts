import { Test, TestingModule } from '@nestjs/testing';
import * as sharp from 'sharp';
import { ContentStrategyService } from './content-strategy.service';
import { ProviderFactory } from '../providers/provider-factory';
import { ITextProvider } from '../providers/interfaces/text-provider.interface';
import { IImageProvider } from '../providers/interfaces/image-provider.interface';
import { CaptionResult, ImageResult } from '../common/types';
import { INSTAGRAM_LIMITS } from '../common/constants';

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

function makeCaptionResult(overrides: Partial<CaptionResult> = {}): CaptionResult {
  return {
    caption: 'Test caption about the topic',
    callToAction: 'Follow for more!',
    hooks: ['Did you know?'],
    ...overrides,
  };
}

describe('ContentStrategyService', () => {
  let service: ContentStrategyService;
  let mockTextProvider: jest.Mocked<ITextProvider>;
  let mockImageProvider: jest.Mocked<IImageProvider>;
  let mockProviderFactory: jest.Mocked<ProviderFactory>;

  beforeEach(async () => {
    mockTextProvider = {
      id: 'mock-text',
      kind: 'text',
      generateCaption: jest.fn().mockResolvedValue(makeCaptionResult()),
      generateHashtags: jest.fn().mockResolvedValue(['#ai', '#tech', '#trending']),
      analyzeTopicComplexity: jest.fn().mockResolvedValue('simple'),
    } as any;

    mockImageProvider = {
      id: 'mock-image',
      kind: 'image',
      generateImage: jest.fn().mockResolvedValue(makeImageResult()),
      generateBatch: jest.fn().mockImplementation((prompts: string[]) =>
        Promise.resolve(prompts.map(() => makeImageResult())),
      ),
      supportsStyle: jest.fn().mockReturnValue(true),
    } as any;

    mockProviderFactory = {
      getTextProvider: jest.fn().mockReturnValue(mockTextProvider),
      getImageProvider: jest.fn().mockReturnValue(mockImageProvider),
      getTemplateProvider: jest.fn().mockReturnValue(null),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContentStrategyService,
        { provide: ProviderFactory, useValue: mockProviderFactory },
      ],
    }).compile();

    service = module.get<ContentStrategyService>(ContentStrategyService);
  });

  describe('planContent with postType "single"', () => {
    it('should return a ContentPlan with postType "single"', async () => {
      const plan = await service.planContent('AI trends', 'single');

      expect(plan.postType).toBe('single');
    });

    it('should contain exactly 1 image', async () => {
      const plan = await service.planContent('AI trends', 'single');

      expect(plan.images).toHaveLength(INSTAGRAM_LIMITS.SINGLE_IMAGE_COUNT);
    });

    it('should include a caption, callToAction, and suggestedHashtags', async () => {
      const plan = await service.planContent('AI trends', 'single');

      expect(plan.caption).toBeDefined();
      expect(plan.caption.length).toBeGreaterThan(0);
      expect(plan.callToAction).toBeDefined();
      expect(plan.suggestedHashtags).toBeDefined();
      expect(Array.isArray(plan.suggestedHashtags)).toBe(true);
    });

    it('should not call analyzeTopicComplexity', async () => {
      await service.planContent('AI trends', 'single');

      expect(mockTextProvider.analyzeTopicComplexity).not.toHaveBeenCalled();
    });

    it('should have images with valid Instagram dimensions', async () => {
      const plan = await service.planContent('AI trends', 'single');

      for (const img of plan.images) {
        expect(img.width).toBe(1080);
        expect(img.height).toBe(1080);
        expect(img.buffer).toBeInstanceOf(Buffer);
      }
    });
  });

  describe('planContent with postType "carousel"', () => {
    it('should return a ContentPlan with postType "carousel"', async () => {
      const plan = await service.planContent('Productivity tips', 'carousel');

      expect(plan.postType).toBe('carousel');
    });

    it('should contain between 2 and 10 images', async () => {
      const plan = await service.planContent('Productivity tips', 'carousel');

      expect(plan.images.length).toBeGreaterThanOrEqual(INSTAGRAM_LIMITS.MIN_CAROUSEL_IMAGES);
      expect(plan.images.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAROUSEL_IMAGES);
    });

    it('should not call analyzeTopicComplexity', async () => {
      await service.planContent('Productivity tips', 'carousel');

      expect(mockTextProvider.analyzeTopicComplexity).not.toHaveBeenCalled();
    });

    it('should have caption within Instagram limit', async () => {
      const plan = await service.planContent('Productivity tips', 'carousel');

      expect(plan.caption.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    });

    it('should have hashtags within Instagram limit', async () => {
      const plan = await service.planContent('Productivity tips', 'carousel');

      expect(plan.suggestedHashtags.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_HASHTAGS);
    });
  });

  describe('planContent with postType "auto"', () => {
    it('should resolve to "single" when topic complexity is simple', async () => {
      mockTextProvider.analyzeTopicComplexity.mockResolvedValue('simple');

      const plan = await service.planContent('Quick tip', 'auto');

      expect(plan.postType).toBe('single');
      expect(plan.images).toHaveLength(1);
      expect(mockTextProvider.analyzeTopicComplexity).toHaveBeenCalledWith('Quick tip');
    });

    it('should resolve to "single" when topic complexity is moderate', async () => {
      mockTextProvider.analyzeTopicComplexity.mockResolvedValue('moderate');

      const plan = await service.planContent('Moderate topic', 'auto');

      expect(plan.postType).toBe('single');
      expect(plan.images).toHaveLength(1);
    });

    it('should resolve to "carousel" when topic complexity is complex', async () => {
      mockTextProvider.analyzeTopicComplexity.mockResolvedValue('complex');

      const plan = await service.planContent('Deep dive into microservices', 'auto');

      expect(plan.postType).toBe('carousel');
      expect(plan.images.length).toBeGreaterThanOrEqual(INSTAGRAM_LIMITS.MIN_CAROUSEL_IMAGES);
      expect(plan.images.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAROUSEL_IMAGES);
    });
  });

  describe('planContent caption truncation', () => {
    it('should truncate caption to 2200 characters when provider returns longer text', async () => {
      const longCaption = 'A'.repeat(3000);
      mockTextProvider.generateCaption.mockResolvedValue(
        makeCaptionResult({ caption: longCaption }),
      );

      const plan = await service.planContent('Topic', 'single');

      expect(plan.caption.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    });
  });

  describe('planContent hashtag limiting', () => {
    it('should limit hashtags to MAX_HASHTAGS even if provider returns more', async () => {
      const manyHashtags = Array.from({ length: 50 }, (_, i) => `#tag${i}`);
      mockTextProvider.generateHashtags.mockResolvedValue(manyHashtags);

      const plan = await service.planContent('Topic', 'single');

      expect(plan.suggestedHashtags.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_HASHTAGS);
    });
  });

  describe('caption length enforcement', () => {
    it('should keep caption unchanged when exactly at 2200 characters', async () => {
      const exactCaption = 'B'.repeat(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
      mockTextProvider.generateCaption.mockResolvedValue(
        makeCaptionResult({ caption: exactCaption }),
      );

      const plan = await service.planContent('Topic', 'single');

      expect(plan.caption.length).toBe(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
      expect(plan.caption).toBe(exactCaption);
    });

    it('should truncate caption at 2201 characters (one over limit)', async () => {
      const overByOne = 'C'.repeat(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH + 1);
      mockTextProvider.generateCaption.mockResolvedValue(
        makeCaptionResult({ caption: overByOne }),
      );

      const plan = await service.planContent('Topic', 'single');

      expect(plan.caption.length).toBe(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    });

    it('should not alter a short caption', async () => {
      const shortCaption = 'Short caption';
      mockTextProvider.generateCaption.mockResolvedValue(
        makeCaptionResult({ caption: shortCaption }),
      );

      const plan = await service.planContent('Topic', 'single');

      expect(plan.caption).toBe(shortCaption);
    });

    it('should enforce caption limit in generateCaption() method', async () => {
      const longCaption = 'D'.repeat(3000);
      mockTextProvider.generateCaption.mockResolvedValue(
        makeCaptionResult({ caption: longCaption }),
      );

      const result = await service.generateCaption('Topic', { tone: 'professional' });

      expect(result.caption.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    });

    it('should enforce caption limit in planCarousel() method', async () => {
      const longCaption = 'E'.repeat(5000);
      mockTextProvider.generateCaption.mockResolvedValue(
        makeCaptionResult({ caption: longCaption }),
      );

      const carousel = await service.planCarousel('Topic', 3);

      expect(carousel.caption.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    });

    it('should enforce caption limit for carousel via planContent()', async () => {
      const longCaption = 'F'.repeat(4000);
      mockTextProvider.generateCaption.mockResolvedValue(
        makeCaptionResult({ caption: longCaption }),
      );

      const plan = await service.planContent('Topic', 'carousel');

      expect(plan.caption.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    });
  });

  describe('image dimension validation', () => {
    it('should pass through images already at correct 1080x1080 dimensions', async () => {
      const correctImage = makeImageResult({ width: 1080, height: 1080 });
      mockImageProvider.generateBatch.mockResolvedValue([correctImage]);

      const plan = await service.planContent('Topic', 'single');

      expect(plan.images[0].width).toBe(1080);
      expect(plan.images[0].height).toBe(1080);
      // Buffer should be the same reference (no resize needed)
      expect(plan.images[0].buffer).toBe(correctImage.buffer);
    });

    it('should resize images with non-Instagram dimensions using sharp', async () => {
      // Create a real 200x200 JPEG image buffer using sharp
      const realBuffer = await (sharp as any)({
        create: { width: 200, height: 200, channels: 3, background: { r: 128, g: 128, b: 128 } },
      })
        .jpeg()
        .toBuffer();

      const wrongSizeImage = makeImageResult({
        buffer: realBuffer,
        width: 200,
        height: 200,
      });
      mockImageProvider.generateBatch.mockResolvedValue([wrongSizeImage]);

      const plan = await service.planContent('Topic', 'single');

      expect(plan.images[0].width).toBe(1080);
      expect(plan.images[0].height).toBe(1080);
      expect(plan.images[0].mimeType).toBe('image/jpeg');
      // Buffer should be different (resized)
      expect(plan.images[0].buffer).not.toBe(wrongSizeImage.buffer);
    });

    it('should resize non-square images to target dimensions', async () => {
      const realBuffer = await (sharp as any)({
        create: { width: 800, height: 600, channels: 3, background: { r: 64, g: 64, b: 64 } },
      })
        .jpeg()
        .toBuffer();

      const rectangularImage = makeImageResult({
        buffer: realBuffer,
        width: 800,
        height: 600,
      });
      mockImageProvider.generateBatch.mockResolvedValue([rectangularImage]);

      const plan = await service.planContent('Topic', 'single');

      expect(plan.images[0].width).toBe(1080);
      expect(plan.images[0].height).toBe(1080);
    });

    it('should preserve altText after resizing', async () => {
      const realBuffer = await (sharp as any)({
        create: { width: 500, height: 500, channels: 3, background: { r: 0, g: 0, b: 0 } },
      })
        .jpeg()
        .toBuffer();

      const image = makeImageResult({
        buffer: realBuffer,
        width: 500,
        height: 500,
        altText: 'My custom alt text',
      });
      mockImageProvider.generateBatch.mockResolvedValue([image]);

      const plan = await service.planContent('Topic', 'single');

      expect(plan.images[0].altText).toBe('My custom alt text');
    });

    it('should resize all carousel images to correct dimensions', async () => {
      const realBuffer = await (sharp as any)({
        create: { width: 640, height: 480, channels: 3, background: { r: 255, g: 0, b: 0 } },
      })
        .jpeg()
        .toBuffer();

      const wrongSizeImages = Array.from({ length: 5 }, () =>
        makeImageResult({ buffer: Buffer.from(realBuffer), width: 640, height: 480 }),
      );
      mockImageProvider.generateBatch.mockResolvedValue(wrongSizeImages);

      const plan = await service.planContent('Topic', 'carousel');

      for (const img of plan.images) {
        expect(img.width).toBe(1080);
        expect(img.height).toBe(1080);
        expect(img.mimeType).toBe('image/jpeg');
      }
    });

    it('should resize images in generateImages() method', async () => {
      const realBuffer = await (sharp as any)({
        create: { width: 300, height: 300, channels: 3, background: { r: 0, g: 255, b: 0 } },
      })
        .jpeg()
        .toBuffer();

      const wrongSizeImage = makeImageResult({
        buffer: realBuffer,
        width: 300,
        height: 300,
      });
      mockImageProvider.generateBatch.mockResolvedValue([wrongSizeImage]);

      const images = await service.generateImages('Topic', 1, { tone: 'professional' });

      expect(images[0].width).toBe(1080);
      expect(images[0].height).toBe(1080);
    });
  });
});
