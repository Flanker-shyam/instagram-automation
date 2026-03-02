import * as fc from 'fast-check';
import { ProviderRegistry } from './provider-registry';
import { ProviderFactory } from './provider-factory';
import { AIProviderConfig } from '../common/types/config';
import { ITextProvider } from './interfaces/text-provider.interface';
import { IImageProvider } from './interfaces/image-provider.interface';
import { ITemplateProvider } from './interfaces/template-provider.interface';
import { CaptionResult, ContentStyle, ImageResult } from '../common/types/content';
import { ImageDimensions, TemplateInfo } from './interfaces';

// --- Stub providers that return deterministic, valid output ---

function stubTextProvider(id: string): ITextProvider {
  return {
    id,
    kind: 'text',
    async generateCaption(
      _topic: string,
      _style: ContentStyle,
    ): Promise<CaptionResult> {
      return {
        caption: `Caption by ${id}`,
        callToAction: 'Follow us!',
        hooks: ['Hook line'],
      };
    },
    async generateHashtags(
      _topic: string,
      count: number,
    ): Promise<string[]> {
      return Array.from({ length: Math.min(count, 30) }, (_, i) => `#tag${i}`);
    },
    async analyzeTopicComplexity(
      _topic: string,
    ): Promise<'simple' | 'moderate' | 'complex'> {
      return 'moderate';
    },
  };
}

function stubImageProvider(id: string): IImageProvider {
  return {
    id,
    kind: 'image',
    async generateImage(
      _prompt: string,
      dimensions: ImageDimensions,
    ): Promise<ImageResult> {
      return {
        buffer: Buffer.from('img'),
        mimeType: 'image/jpeg',
        width: dimensions.width,
        height: dimensions.height,
        altText: `Image by ${id}`,
      };
    },
    async generateBatch(
      prompts: string[],
      dimensions: ImageDimensions,
    ): Promise<ImageResult[]> {
      return Promise.all(prompts.map((p) => this.generateImage(p, dimensions)));
    },
    supportsStyle(_style: string): boolean {
      return true;
    },
  };
}

function stubTemplateProvider(id: string): ITemplateProvider {
  return {
    id,
    kind: 'template',
    async renderTemplate(
      _templateId: string,
      _variables: Record<string, string>,
    ): Promise<ImageResult> {
      return {
        buffer: Buffer.from('tpl'),
        mimeType: 'image/png',
        width: 1080,
        height: 1080,
        altText: `Template by ${id}`,
      };
    },
    async listTemplates(): Promise<TemplateInfo[]> {
      return [{ id: 'tpl-1', name: 'Default', previewUrl: 'https://example.com' }];
    },
  };
}

// --- Arbitraries ---

/** Generate a non-empty list of unique provider IDs (1-5 providers) */
const providerIdsArb = fc
  .uniqueArray(fc.stringMatching(/^[a-z][a-z0-9-]{1,20}$/), { minLength: 2, maxLength: 5 })
  .filter((ids) => ids.length >= 2);

/** Pick two distinct indices from an array */
function twoDistinctIndices(length: number) {
  return fc
    .tuple(fc.nat({ max: length - 1 }), fc.nat({ max: length - 1 }))
    .filter(([a, b]) => a !== b);
}

// --- Helpers ---

function buildRegistryAndConfig(
  kind: 'text' | 'image' | 'template',
  ids: string[],
  defaultId: string,
): { registry: ProviderRegistry; config: AIProviderConfig } {
  const registry = new ProviderRegistry();
  const providers: AIProviderConfig['providers'] = {};

  for (const id of ids) {
    providers[id] = { kind, apiKey: `key-${id}`, options: {}, enabled: true };
    if (kind === 'text') registry.registerText(stubTextProvider(id));
    else if (kind === 'image') registry.registerImage(stubImageProvider(id));
    else registry.registerTemplate(stubTemplateProvider(id));
  }

  // Always need a valid text + image default for the config
  const baseText = kind === 'text' ? defaultId : ids[0];
  const baseImage = kind === 'image' ? defaultId : ids[0];

  if (kind !== 'text') {
    providers[baseText] = { kind: 'text', apiKey: 'k', options: {}, enabled: true };
    registry.registerText(stubTextProvider(baseText));
  }
  if (kind !== 'image') {
    providers[baseImage] = { kind: 'image', apiKey: 'k', options: {}, enabled: true };
    registry.registerImage(stubImageProvider(baseImage));
  }

  const config: AIProviderConfig = {
    defaultTextProvider: baseText,
    defaultImageProvider: baseImage,
    providers,
    ...(kind === 'template' ? { defaultTemplateProvider: defaultId } : {}),
  };

  return { registry, config };
}

// --- Property Tests ---

describe('Property 16: Provider Substitutability', () => {
  it('text: swapping default text provider always produces a valid CaptionResult', async () => {
    await fc.assert(
      fc.asyncProperty(
        providerIdsArb,
        fc.stringMatching(/^[A-Za-z ]{1,50}$/),
        async (ids, topic) => {
          const [idxA, idxB] = [0, 1];
          const idA = ids[idxA];
          const idB = ids[idxB];

          // Build with provider A as default
          const setupA = buildRegistryAndConfig('text', ids, idA);
          const factoryA = new ProviderFactory(setupA.registry, setupA.config);
          const resultA = await factoryA.getTextProvider().generateCaption(topic, { tone: 'casual' });

          // Build with provider B as default
          const setupB = buildRegistryAndConfig('text', ids, idB);
          const factoryB = new ProviderFactory(setupB.registry, {
            ...setupB.config,
            defaultTextProvider: idB,
          });
          const resultB = await factoryB.getTextProvider().generateCaption(topic, { tone: 'casual' });

          // Both must satisfy the CaptionResult contract
          for (const result of [resultA, resultB]) {
            expect(typeof result.caption).toBe('string');
            expect(result.caption.length).toBeGreaterThan(0);
            expect(result.caption.length).toBeLessThanOrEqual(2200);
            expect(typeof result.callToAction).toBe('string');
            expect(Array.isArray(result.hooks)).toBe(true);
          }
        },
      ),
      { numRuns: 50 },
    );
  });

  it('text: swapping default text provider always produces valid hashtags', async () => {
    await fc.assert(
      fc.asyncProperty(
        providerIdsArb,
        fc.stringMatching(/^[A-Za-z ]{1,50}$/),
        fc.integer({ min: 1, max: 30 }),
        async (ids, topic, count) => {
          for (const defaultId of [ids[0], ids[1]]) {
            const { registry, config } = buildRegistryAndConfig('text', ids, defaultId);
            const factory = new ProviderFactory(registry, {
              ...config,
              defaultTextProvider: defaultId,
            });
            const hashtags = await factory.getTextProvider().generateHashtags(topic, count);

            expect(Array.isArray(hashtags)).toBe(true);
            expect(hashtags.length).toBeLessThanOrEqual(30);
            for (const tag of hashtags) {
              expect(typeof tag).toBe('string');
            }
          }
        },
      ),
      { numRuns: 50 },
    );
  });

  it('text: swapping default text provider always returns valid complexity', async () => {
    await fc.assert(
      fc.asyncProperty(
        providerIdsArb,
        fc.stringMatching(/^[A-Za-z ]{1,50}$/),
        async (ids, topic) => {
          for (const defaultId of [ids[0], ids[1]]) {
            const { registry, config } = buildRegistryAndConfig('text', ids, defaultId);
            const factory = new ProviderFactory(registry, {
              ...config,
              defaultTextProvider: defaultId,
            });
            const complexity = await factory.getTextProvider().analyzeTopicComplexity(topic);

            expect(['simple', 'moderate', 'complex']).toContain(complexity);
          }
        },
      ),
      { numRuns: 50 },
    );
  });

  it('image: swapping default image provider always produces a valid ImageResult', async () => {
    await fc.assert(
      fc.asyncProperty(
        providerIdsArb,
        fc.stringMatching(/^[A-Za-z ]{1,50}$/),
        fc.constantFrom(
          { width: 1080, height: 1080 },
          { width: 1080, height: 1350 },
          { width: 1080, height: 608 },
        ),
        async (ids, prompt, dimensions) => {
          for (const defaultId of [ids[0], ids[1]]) {
            const { registry, config } = buildRegistryAndConfig('image', ids, defaultId);
            const factory = new ProviderFactory(registry, {
              ...config,
              defaultImageProvider: defaultId,
            });
            const result = await factory.getImageProvider().generateImage(prompt, dimensions);

            expect(Buffer.isBuffer(result.buffer)).toBe(true);
            expect(['image/jpeg', 'image/png']).toContain(result.mimeType);
            expect(result.width).toBe(dimensions.width);
            expect(result.height).toBe(dimensions.height);
            expect(typeof result.altText).toBe('string');
          }
        },
      ),
      { numRuns: 50 },
    );
  });

  it('image: swapping default image provider always produces valid batch results', async () => {
    await fc.assert(
      fc.asyncProperty(
        providerIdsArb,
        fc.array(fc.stringMatching(/^[A-Za-z ]{1,30}$/), { minLength: 1, maxLength: 5 }),
        async (ids, prompts) => {
          const dims = { width: 1080, height: 1080 };
          for (const defaultId of [ids[0], ids[1]]) {
            const { registry, config } = buildRegistryAndConfig('image', ids, defaultId);
            const factory = new ProviderFactory(registry, {
              ...config,
              defaultImageProvider: defaultId,
            });
            const results = await factory.getImageProvider().generateBatch(prompts, dims);

            expect(results.length).toBe(prompts.length);
            for (const r of results) {
              expect(Buffer.isBuffer(r.buffer)).toBe(true);
              expect(['image/jpeg', 'image/png']).toContain(r.mimeType);
            }
          }
        },
      ),
      { numRuns: 30 },
    );
  });

  it('template: swapping default template provider always produces a valid ImageResult', async () => {
    await fc.assert(
      fc.asyncProperty(
        providerIdsArb,
        fc.dictionary(
          fc.stringMatching(/^[a-z]{1,10}$/),
          fc.stringMatching(/^[A-Za-z0-9 ]{1,20}$/),
          { minKeys: 1, maxKeys: 3 },
        ),
        async (ids, variables) => {
          for (const defaultId of [ids[0], ids[1]]) {
            const { registry, config } = buildRegistryAndConfig('template', ids, defaultId);
            const factory = new ProviderFactory(registry, {
              ...config,
              defaultTemplateProvider: defaultId,
            });
            const tplProvider = factory.getTemplateProvider();
            expect(tplProvider).not.toBeNull();

            const result = await tplProvider!.renderTemplate('tpl-1', variables);

            expect(Buffer.isBuffer(result.buffer)).toBe(true);
            expect(['image/jpeg', 'image/png']).toContain(result.mimeType);
            expect(typeof result.width).toBe('number');
            expect(typeof result.height).toBe('number');
            expect(typeof result.altText).toBe('string');
          }
        },
      ),
      { numRuns: 30 },
    );
  });
});
