import * as fc from 'fast-check';
import { ProviderRegistry } from './provider-registry';
import { ProviderFactory } from './provider-factory';
import { AIProviderConfig, ProviderEntry } from '../common/types/config';
import { ITextProvider } from './interfaces/text-provider.interface';
import { IImageProvider } from './interfaces/image-provider.interface';
import { ITemplateProvider } from './interfaces/template-provider.interface';
import { CaptionResult, ContentStyle, ImageResult } from '../common/types/content';
import { ImageDimensions, TemplateInfo } from './interfaces';

// --- Stub providers ---

function stubTextProvider(id: string): ITextProvider {
  return {
    id,
    kind: 'text',
    async generateCaption(_topic: string, _style: ContentStyle): Promise<CaptionResult> {
      return { caption: `Caption by ${id}`, callToAction: 'Follow!', hooks: ['Hook'] };
    },
    async generateHashtags(_topic: string, count: number): Promise<string[]> {
      return Array.from({ length: Math.min(count, 30) }, (_, i) => `#tag${i}`);
    },
    async analyzeTopicComplexity(_topic: string): Promise<'simple' | 'moderate' | 'complex'> {
      return 'moderate';
    },
  };
}

function stubImageProvider(id: string): IImageProvider {
  return {
    id,
    kind: 'image',
    async generateImage(_prompt: string, dimensions: ImageDimensions): Promise<ImageResult> {
      return {
        buffer: Buffer.from('img'),
        mimeType: 'image/jpeg',
        width: dimensions.width,
        height: dimensions.height,
        altText: `Image by ${id}`,
      };
    },
    async generateBatch(prompts: string[], dimensions: ImageDimensions): Promise<ImageResult[]> {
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
    async renderTemplate(_templateId: string, _variables: Record<string, string>): Promise<ImageResult> {
      return { buffer: Buffer.from('tpl'), mimeType: 'image/png', width: 1080, height: 1080, altText: `Template by ${id}` };
    },
    async listTemplates(): Promise<TemplateInfo[]> {
      return [{ id: 'tpl-1', name: 'Default', previewUrl: 'https://example.com' }];
    },
  };
}

// --- Arbitraries ---

/** Valid provider ID: starts with lowercase letter, followed by 1-20 lowercase alphanumeric or hyphens */
const providerIdArb = fc.stringMatching(/^[a-z][a-z0-9-]{1,20}$/);

/** Generate a set of unique provider IDs (at least 2) */
const providerIdSetArb = fc.uniqueArray(providerIdArb, { minLength: 2, maxLength: 6 });

// --- Property Tests ---

/**
 * **Validates: Requirements 14.1–14.6**
 *
 * Property 17: Registry Completeness
 * For any AIProviderConfig, the defaultTextProvider and defaultImageProvider values must
 * reference provider IDs that exist in the ProviderRegistry and are enabled. If a referenced
 * provider is missing or disabled, the system fails fast at startup with a descriptive error.
 */
describe('Property 17: Registry Completeness', () => {
  it('validate() throws when defaultTextProvider references an unregistered text provider', () => {
    fc.assert(
      fc.property(
        providerIdSetArb,
        providerIdArb.filter((id) => true), // unregistered ID
        (registeredIds, unregisteredId) => {
          // Ensure the unregistered ID is truly not in the registered set
          fc.pre(!registeredIds.includes(unregisteredId));

          const registry = new ProviderRegistry();

          // Register only the known providers as text providers
          for (const id of registeredIds) {
            registry.registerText(stubTextProvider(id));
          }

          // Also need a valid image provider for the config
          const imageId = registeredIds[0];
          registry.registerImage(stubImageProvider(imageId));

          // Build config that references the unregistered ID as default text provider
          const providers: Record<string, ProviderEntry> = {};
          for (const id of registeredIds) {
            providers[id] = { kind: 'text', apiKey: `key-${id}`, options: {}, enabled: true };
          }
          // Add the unregistered ID to config.providers so validate() passes the config check
          // but it's NOT registered in the registry
          providers[unregisteredId] = { kind: 'text', apiKey: `key-${unregisteredId}`, options: {}, enabled: true };
          providers[imageId] = { kind: 'image', apiKey: `key-${imageId}`, options: {}, enabled: true };

          const config: AIProviderConfig = {
            defaultTextProvider: unregisteredId,
            defaultImageProvider: imageId,
            providers,
          };

          const factory = new ProviderFactory(registry, config);
          expect(() => factory.validate()).toThrow();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('validate() throws when defaultImageProvider references an unregistered image provider', () => {
    fc.assert(
      fc.property(
        providerIdSetArb,
        providerIdArb,
        (registeredIds, unregisteredId) => {
          fc.pre(!registeredIds.includes(unregisteredId));

          const registry = new ProviderRegistry();

          // Register only the known providers as image providers
          for (const id of registeredIds) {
            registry.registerImage(stubImageProvider(id));
          }

          // Need a valid text provider
          const textId = registeredIds[0];
          registry.registerText(stubTextProvider(textId));

          const providers: Record<string, ProviderEntry> = {};
          providers[textId] = { kind: 'text', apiKey: `key-${textId}`, options: {}, enabled: true };
          for (const id of registeredIds) {
            providers[id] = { kind: 'image', apiKey: `key-${id}`, options: {}, enabled: true };
          }
          // Unregistered image provider in config but NOT in registry
          providers[unregisteredId] = { kind: 'image', apiKey: `key-${unregisteredId}`, options: {}, enabled: true };

          const config: AIProviderConfig = {
            defaultTextProvider: textId,
            defaultImageProvider: unregisteredId,
            providers,
          };

          const factory = new ProviderFactory(registry, config);
          expect(() => factory.validate()).toThrow();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('validate() throws when defaultTemplateProvider references an unregistered template provider', () => {
    fc.assert(
      fc.property(
        providerIdSetArb,
        providerIdArb,
        (registeredIds, unregisteredId) => {
          fc.pre(!registeredIds.includes(unregisteredId));

          const registry = new ProviderRegistry();

          // Register text + image providers (valid)
          const textId = registeredIds[0];
          const imageId = registeredIds[1];
          registry.registerText(stubTextProvider(textId));
          registry.registerImage(stubImageProvider(imageId));

          // Register some template providers but NOT the unregistered one
          for (const id of registeredIds) {
            registry.registerTemplate(stubTemplateProvider(id));
          }

          const providers: Record<string, ProviderEntry> = {};
          providers[textId] = { kind: 'text', apiKey: `key-${textId}`, options: {}, enabled: true };
          providers[imageId] = { kind: 'image', apiKey: `key-${imageId}`, options: {}, enabled: true };
          for (const id of registeredIds) {
            providers[id] = providers[id] || { kind: 'template', apiKey: `key-${id}`, options: {}, enabled: true };
          }
          // Unregistered template in config but NOT in registry
          providers[unregisteredId] = { kind: 'template', apiKey: `key-${unregisteredId}`, options: {}, enabled: true };

          const config: AIProviderConfig = {
            defaultTextProvider: textId,
            defaultImageProvider: imageId,
            defaultTemplateProvider: unregisteredId,
            providers,
          };

          const factory = new ProviderFactory(registry, config);
          expect(() => factory.validate()).toThrow();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('validate() throws when default text provider exists in config but is disabled', () => {
    fc.assert(
      fc.property(
        providerIdSetArb,
        (ids) => {
          const disabledId = ids[0];
          const imageId = ids[1];

          const registry = new ProviderRegistry();
          // Register all providers
          for (const id of ids) {
            registry.registerText(stubTextProvider(id));
          }
          registry.registerImage(stubImageProvider(imageId));

          const providers: Record<string, ProviderEntry> = {};
          for (const id of ids) {
            providers[id] = { kind: 'text', apiKey: `key-${id}`, options: {}, enabled: id !== disabledId };
          }
          // The disabled provider is in config.providers but enabled: false
          providers[disabledId] = { kind: 'text', apiKey: `key-${disabledId}`, options: {}, enabled: false };
          providers[imageId] = { kind: 'image', apiKey: `key-${imageId}`, options: {}, enabled: true };

          const config: AIProviderConfig = {
            defaultTextProvider: disabledId,
            defaultImageProvider: imageId,
            providers,
          };

          const factory = new ProviderFactory(registry, config);
          expect(() => factory.validate()).toThrow(/disabled|not configured/i);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('validate() throws when default image provider exists in config but is disabled', () => {
    fc.assert(
      fc.property(
        providerIdSetArb,
        (ids) => {
          const textId = ids[0];
          const disabledImageId = ids[1];

          const registry = new ProviderRegistry();
          registry.registerText(stubTextProvider(textId));
          for (const id of ids) {
            registry.registerImage(stubImageProvider(id));
          }

          const providers: Record<string, ProviderEntry> = {};
          providers[textId] = { kind: 'text', apiKey: `key-${textId}`, options: {}, enabled: true };
          for (const id of ids) {
            providers[id] = providers[id] || { kind: 'image', apiKey: `key-${id}`, options: {}, enabled: id !== disabledImageId };
          }
          providers[disabledImageId] = { kind: 'image', apiKey: `key-${disabledImageId}`, options: {}, enabled: false };

          const config: AIProviderConfig = {
            defaultTextProvider: textId,
            defaultImageProvider: disabledImageId,
            providers,
          };

          const factory = new ProviderFactory(registry, config);
          expect(() => factory.validate()).toThrow(/disabled|not configured/i);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('validate() throws when default template provider exists in config but is disabled', () => {
    fc.assert(
      fc.property(
        providerIdSetArb,
        (ids) => {
          fc.pre(ids.length >= 3);

          const textId = ids[0];
          const imageId = ids[1];
          const disabledTplId = ids[2];

          const registry = new ProviderRegistry();
          registry.registerText(stubTextProvider(textId));
          registry.registerImage(stubImageProvider(imageId));
          for (const id of ids) {
            registry.registerTemplate(stubTemplateProvider(id));
          }

          const providers: Record<string, ProviderEntry> = {};
          providers[textId] = { kind: 'text', apiKey: `key-${textId}`, options: {}, enabled: true };
          providers[imageId] = { kind: 'image', apiKey: `key-${imageId}`, options: {}, enabled: true };
          providers[disabledTplId] = { kind: 'template', apiKey: `key-${disabledTplId}`, options: {}, enabled: false };

          const config: AIProviderConfig = {
            defaultTextProvider: textId,
            defaultImageProvider: imageId,
            defaultTemplateProvider: disabledTplId,
            providers,
          };

          const factory = new ProviderFactory(registry, config);
          expect(() => factory.validate()).toThrow(/disabled|not configured/i);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('validate() succeeds when all referenced providers are registered and enabled', () => {
    fc.assert(
      fc.property(
        providerIdSetArb,
        fc.boolean(),
        (ids, includeTemplate) => {
          fc.pre(ids.length >= 3 || !includeTemplate);

          const textId = ids[0];
          const imageId = ids[1];
          const tplId = includeTemplate && ids.length >= 3 ? ids[2] : undefined;

          const registry = new ProviderRegistry();
          registry.registerText(stubTextProvider(textId));
          registry.registerImage(stubImageProvider(imageId));
          if (tplId) {
            registry.registerTemplate(stubTemplateProvider(tplId));
          }

          const providers: Record<string, ProviderEntry> = {};
          providers[textId] = { kind: 'text', apiKey: `key-${textId}`, options: {}, enabled: true };
          providers[imageId] = { kind: 'image', apiKey: `key-${imageId}`, options: {}, enabled: true };
          if (tplId) {
            providers[tplId] = { kind: 'template', apiKey: `key-${tplId}`, options: {}, enabled: true };
          }

          const config: AIProviderConfig = {
            defaultTextProvider: textId,
            defaultImageProvider: imageId,
            ...(tplId ? { defaultTemplateProvider: tplId } : {}),
            providers,
          };

          const factory = new ProviderFactory(registry, config);
          expect(() => factory.validate()).not.toThrow();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('getTextProvider() throws when config references unregistered text provider', () => {
    fc.assert(
      fc.property(
        providerIdArb,
        providerIdArb,
        (registeredId, unregisteredId) => {
          fc.pre(registeredId !== unregisteredId);

          const registry = new ProviderRegistry();
          registry.registerText(stubTextProvider(registeredId));
          registry.registerImage(stubImageProvider(registeredId));

          const providers: Record<string, ProviderEntry> = {};
          providers[unregisteredId] = { kind: 'text', apiKey: 'k', options: {}, enabled: true };
          providers[registeredId] = { kind: 'image', apiKey: 'k', options: {}, enabled: true };

          const config: AIProviderConfig = {
            defaultTextProvider: unregisteredId,
            defaultImageProvider: registeredId,
            providers,
          };

          const factory = new ProviderFactory(registry, config);
          expect(() => factory.getTextProvider()).toThrow(/not found/i);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('getImageProvider() throws when config references unregistered image provider', () => {
    fc.assert(
      fc.property(
        providerIdArb,
        providerIdArb,
        (registeredId, unregisteredId) => {
          fc.pre(registeredId !== unregisteredId);

          const registry = new ProviderRegistry();
          registry.registerText(stubTextProvider(registeredId));
          registry.registerImage(stubImageProvider(registeredId));

          const providers: Record<string, ProviderEntry> = {};
          providers[registeredId] = { kind: 'text', apiKey: 'k', options: {}, enabled: true };
          providers[unregisteredId] = { kind: 'image', apiKey: 'k', options: {}, enabled: true };

          const config: AIProviderConfig = {
            defaultTextProvider: registeredId,
            defaultImageProvider: unregisteredId,
            providers,
          };

          const factory = new ProviderFactory(registry, config);
          expect(() => factory.getImageProvider()).toThrow(/not found/i);
        },
      ),
      { numRuns: 50 },
    );
  });
});
