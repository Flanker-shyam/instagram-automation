import * as fc from 'fast-check';
import { ContentStrategyService } from './content-strategy.service';
import { ProviderFactory } from '../providers/provider-factory';
import { ITextProvider } from '../providers/interfaces/text-provider.interface';
import { IImageProvider } from '../providers/interfaces/image-provider.interface';
import { CaptionResult, ContentStyle, ImageResult } from '../common/types';
import { INSTAGRAM_LIMITS, VALID_IMAGE_DIMENSIONS } from '../common/constants';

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

/**
 * Build a mock text provider that returns a caption of the given length.
 * The caption is built from repeating characters so we can control its size.
 */
function buildMockTextProvider(captionLength: number): jest.Mocked<ITextProvider> {
  const caption = 'A'.repeat(captionLength);
  return {
    id: 'mock-text',
    kind: 'text',
    generateCaption: jest.fn().mockResolvedValue({
      caption,
      callToAction: 'Follow!',
      hooks: ['Hook'],
    } as CaptionResult),
    generateHashtags: jest.fn().mockResolvedValue(['#ai', '#tech']),
    analyzeTopicComplexity: jest.fn().mockResolvedValue('simple'),
  } as any;
}

function buildMockImageProvider(): jest.Mocked<IImageProvider> {
  return {
    id: 'mock-image',
    kind: 'image',
    generateImage: jest.fn().mockResolvedValue(makeImageResult()),
    generateBatch: jest.fn().mockImplementation((prompts: string[]) =>
      Promise.resolve(prompts.map(() => makeImageResult())),
    ),
    supportsStyle: jest.fn().mockReturnValue(true),
  } as any;
}

function buildService(
  textProvider: ITextProvider,
  imageProvider: IImageProvider,
): ContentStrategyService {
  const mockFactory = {
    getTextProvider: jest.fn().mockReturnValue(textProvider),
    getImageProvider: jest.fn().mockReturnValue(imageProvider),
    getTemplateProvider: jest.fn().mockReturnValue(null),
  } as unknown as ProviderFactory;

  return new ContentStrategyService(mockFactory);
}

// --- Arbitraries ---

/** Generate a non-empty topic string (1-100 printable ASCII chars) */
const topicArb = fc.stringMatching(/^[A-Za-z0-9 ]{1,100}$/).filter((s) => s.trim().length > 0);

/** Generate a caption length that may exceed the Instagram limit */
const captionLengthArb = fc.integer({ min: 1, max: 5000 });

/** Generate a slide count for carousel (may be outside valid range to test clamping) */
const slideCountArb = fc.integer({ min: 1, max: 15 });

// ============================================================
// Property 2: Image Count Invariant
// **Validates: Requirements 3.1, 3.2, 3.3, 7.5**
// ============================================================

describe('Property 2: Image Count Invariant', () => {
  it('single post always returns exactly 1 image for any topic', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, async (topic) => {
        const textProvider = buildMockTextProvider(100);
        const imageProvider = buildMockImageProvider();
        const service = buildService(textProvider, imageProvider);

        const plan = await service.planContent(topic, 'single');

        expect(plan.postType).toBe('single');
        expect(plan.images).toHaveLength(INSTAGRAM_LIMITS.SINGLE_IMAGE_COUNT);
      }),
      { numRuns: 100 },
    );
  });

  it('carousel post always returns between 2 and 10 images for any topic', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, async (topic) => {
        const textProvider = buildMockTextProvider(100);
        const imageProvider = buildMockImageProvider();
        const service = buildService(textProvider, imageProvider);

        const plan = await service.planContent(topic, 'carousel');

        expect(plan.postType).toBe('carousel');
        expect(plan.images.length).toBeGreaterThanOrEqual(INSTAGRAM_LIMITS.MIN_CAROUSEL_IMAGES);
        expect(plan.images.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAROUSEL_IMAGES);
      }),
      { numRuns: 100 },
    );
  });

  it('auto post resolves to valid single or carousel format for any topic', async () => {
    await fc.assert(
      fc.asyncProperty(
        topicArb,
        fc.constantFrom<'simple' | 'moderate' | 'complex'>('simple', 'moderate', 'complex'),
        async (topic, complexity) => {
          const textProvider = buildMockTextProvider(100);
          textProvider.analyzeTopicComplexity.mockResolvedValue(complexity);
          const imageProvider = buildMockImageProvider();
          const service = buildService(textProvider, imageProvider);

          const plan = await service.planContent(topic, 'auto');

          expect(['single', 'carousel']).toContain(plan.postType);
          if (plan.postType === 'single') {
            expect(plan.images).toHaveLength(INSTAGRAM_LIMITS.SINGLE_IMAGE_COUNT);
          } else {
            expect(plan.images.length).toBeGreaterThanOrEqual(INSTAGRAM_LIMITS.MIN_CAROUSEL_IMAGES);
            expect(plan.images.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAROUSEL_IMAGES);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});


// ============================================================
// Property 3: Caption Length Invariant
// **Validates: Requirements 3.4, 4.3, 7.4**
// ============================================================

describe('Property 3: Caption Length Invariant', () => {
  it('planContent caption never exceeds 2200 characters regardless of provider output length', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, captionLengthArb, async (topic, captionLen) => {
        const textProvider = buildMockTextProvider(captionLen);
        const imageProvider = buildMockImageProvider();
        const service = buildService(textProvider, imageProvider);

        const plan = await service.planContent(topic, 'single');

        expect(plan.caption.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
      }),
      { numRuns: 100 },
    );
  });

  it('planCarousel caption never exceeds 2200 characters regardless of provider output length', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, captionLengthArb, slideCountArb, async (topic, captionLen, slides) => {
        const textProvider = buildMockTextProvider(captionLen);
        const imageProvider = buildMockImageProvider();
        const service = buildService(textProvider, imageProvider);

        const carousel = await service.planCarousel(topic, slides);

        expect(carousel.caption.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
      }),
      { numRuns: 100 },
    );
  });

  it('generateCaption never exceeds 2200 characters regardless of provider output length', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, captionLengthArb, async (topic, captionLen) => {
        const textProvider = buildMockTextProvider(captionLen);
        const imageProvider = buildMockImageProvider();
        const service = buildService(textProvider, imageProvider);

        const result = await service.generateCaption(topic, { tone: 'professional' });

        expect(result.caption.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
      }),
      { numRuns: 100 },
    );
  });
});

// ============================================================
// Property 5: Image Dimension Validity
// **Validates: Requirement 3.5**
// ============================================================

const ALLOWED_DIMENSIONS = VALID_IMAGE_DIMENSIONS.map((d) => `${d.width}x${d.height}`);

describe('Property 5: Image Dimension Validity', () => {
  it('all images in planContent match allowed Instagram dimensions', async () => {
    await fc.assert(
      fc.asyncProperty(
        topicArb,
        fc.constantFrom<'single' | 'carousel'>('single', 'carousel'),
        async (topic, postType) => {
          const textProvider = buildMockTextProvider(100);
          const imageProvider = buildMockImageProvider();
          const service = buildService(textProvider, imageProvider);

          const plan = await service.planContent(topic, postType);

          for (const img of plan.images) {
            const dimKey = `${img.width}x${img.height}`;
            expect(ALLOWED_DIMENSIONS).toContain(dimKey);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('all images in generateImages match allowed Instagram dimensions', async () => {
    await fc.assert(
      fc.asyncProperty(
        topicArb,
        fc.integer({ min: 1, max: 10 }),
        async (topic, count) => {
          const textProvider = buildMockTextProvider(100);
          const imageProvider = buildMockImageProvider();
          const service = buildService(textProvider, imageProvider);

          const images = await service.generateImages(topic, count, { tone: 'professional' });

          for (const img of images) {
            const dimKey = `${img.width}x${img.height}`;
            expect(ALLOWED_DIMENSIONS).toContain(dimKey);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('all carousel slide images match allowed Instagram dimensions', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, slideCountArb, async (topic, slides) => {
        const textProvider = buildMockTextProvider(100);
        const imageProvider = buildMockImageProvider();
        const service = buildService(textProvider, imageProvider);

        const carousel = await service.planCarousel(topic, slides);

        for (const slide of carousel.slides) {
          const dimKey = `${slide.image.width}x${slide.image.height}`;
          expect(ALLOWED_DIMENSIONS).toContain(dimKey);
        }
      }),
      { numRuns: 100 },
    );
  });
});

// ============================================================
// Property 6: Carousel Slide Sequential Indexing
// **Validates: Requirement 3.6**
// ============================================================

describe('Property 6: Carousel Slide Sequential Indexing', () => {
  it('carousel slides have sequential indices starting from 0', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, slideCountArb, async (topic, slideCount) => {
        const textProvider = buildMockTextProvider(100);
        const imageProvider = buildMockImageProvider();
        const service = buildService(textProvider, imageProvider);

        const carousel = await service.planCarousel(topic, slideCount);

        // Verify sequential indexing starting from 0
        for (let i = 0; i < carousel.slides.length; i++) {
          expect(carousel.slides[i].index).toBe(i);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('every carousel slide contains a non-empty image buffer', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, slideCountArb, async (topic, slideCount) => {
        const textProvider = buildMockTextProvider(100);
        const imageProvider = buildMockImageProvider();
        const service = buildService(textProvider, imageProvider);

        const carousel = await service.planCarousel(topic, slideCount);

        for (const slide of carousel.slides) {
          expect(Buffer.isBuffer(slide.image.buffer)).toBe(true);
          expect(slide.image.buffer.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('carousel slide count is clamped between MIN and MAX carousel images', async () => {
    await fc.assert(
      fc.asyncProperty(topicArb, slideCountArb, async (topic, slideCount) => {
        const textProvider = buildMockTextProvider(100);
        const imageProvider = buildMockImageProvider();
        const service = buildService(textProvider, imageProvider);

        const carousel = await service.planCarousel(topic, slideCount);

        expect(carousel.slides.length).toBeGreaterThanOrEqual(INSTAGRAM_LIMITS.MIN_CAROUSEL_IMAGES);
        expect(carousel.slides.length).toBeLessThanOrEqual(INSTAGRAM_LIMITS.MAX_CAROUSEL_IMAGES);
      }),
      { numRuns: 100 },
    );
  });
});
