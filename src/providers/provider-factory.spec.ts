import { ProviderRegistry } from './provider-registry';
import { ProviderFactory } from './provider-factory';
import { AIProviderConfig } from '../common/types/config';
import { ITextProvider } from './interfaces/text-provider.interface';
import { IImageProvider } from './interfaces/image-provider.interface';
import { ITemplateProvider } from './interfaces/template-provider.interface';

function mockTextProvider(id: string): ITextProvider {
  return {
    id,
    kind: 'text',
    generateCaption: jest.fn(),
    generateHashtags: jest.fn(),
    analyzeTopicComplexity: jest.fn(),
  };
}

function mockImageProvider(id: string): IImageProvider {
  return {
    id,
    kind: 'image',
    generateImage: jest.fn(),
    generateBatch: jest.fn(),
    supportsStyle: jest.fn(),
  };
}

function mockTemplateProvider(id: string): ITemplateProvider {
  return {
    id,
    kind: 'template',
    renderTemplate: jest.fn(),
    listTemplates: jest.fn(),
  };
}

function makeConfig(overrides?: Partial<AIProviderConfig>): AIProviderConfig {
  return {
    defaultTextProvider: 'openai-gpt4o',
    defaultImageProvider: 'dalle3',
    providers: {
      'openai-gpt4o': { kind: 'text', apiKey: 'k1', options: {}, enabled: true },
      'dalle3': { kind: 'image', apiKey: 'k2', options: {}, enabled: true },
    },
    ...overrides,
  };
}

describe('ProviderFactory', () => {
  let registry: ProviderRegistry;

  beforeEach(() => {
    registry = new ProviderRegistry();
  });

  describe('getTextProvider', () => {
    it('should resolve the correct default text provider from registry', () => {
      const textProvider = mockTextProvider('openai-gpt4o');
      registry.registerText(textProvider);

      const factory = new ProviderFactory(registry, makeConfig());
      expect(factory.getTextProvider()).toBe(textProvider);
    });

    it('should throw when the default text provider is not registered', () => {
      const factory = new ProviderFactory(registry, makeConfig());
      expect(() => factory.getTextProvider()).toThrow('Text provider "openai-gpt4o" not found');
    });
  });

  describe('getImageProvider', () => {
    it('should resolve the correct default image provider from registry', () => {
      const imageProvider = mockImageProvider('dalle3');
      registry.registerImage(imageProvider);

      const factory = new ProviderFactory(registry, makeConfig());
      expect(factory.getImageProvider()).toBe(imageProvider);
    });

    it('should throw when the default image provider is not registered', () => {
      const factory = new ProviderFactory(registry, makeConfig());
      expect(() => factory.getImageProvider()).toThrow('Image provider "dalle3" not found');
    });
  });

  describe('getTemplateProvider', () => {
    it('should resolve the correct default template provider from registry', () => {
      const tplProvider = mockTemplateProvider('openclaw');
      registry.registerTemplate(tplProvider);

      const config = makeConfig({
        defaultTemplateProvider: 'openclaw',
        providers: {
          'openai-gpt4o': { kind: 'text', apiKey: 'k1', options: {}, enabled: true },
          'dalle3': { kind: 'image', apiKey: 'k2', options: {}, enabled: true },
          'openclaw': { kind: 'template', apiKey: 'k3', options: {}, enabled: true },
        },
      });

      const factory = new ProviderFactory(registry, config);
      expect(factory.getTemplateProvider()).toBe(tplProvider);
    });

    it('should return null when no defaultTemplateProvider is configured', () => {
      const factory = new ProviderFactory(registry, makeConfig());
      expect(factory.getTemplateProvider()).toBeNull();
    });
  });

  describe('validate', () => {
    it('should throw when default text provider is missing from config.providers', () => {
      const config = makeConfig({
        providers: {
          'dalle3': { kind: 'image', apiKey: 'k2', options: {}, enabled: true },
        },
      });
      const factory = new ProviderFactory(registry, config);
      expect(() => factory.validate()).toThrow('Default text provider "openai-gpt4o" is not configured or is disabled');
    });

    it('should throw when default text provider is disabled in config.providers', () => {
      const config = makeConfig({
        providers: {
          'openai-gpt4o': { kind: 'text', apiKey: 'k1', options: {}, enabled: false },
          'dalle3': { kind: 'image', apiKey: 'k2', options: {}, enabled: true },
        },
      });
      const factory = new ProviderFactory(registry, config);
      expect(() => factory.validate()).toThrow('Default text provider "openai-gpt4o" is not configured or is disabled');
    });

    it('should throw when default image provider is missing from config.providers', () => {
      const config = makeConfig({
        providers: {
          'openai-gpt4o': { kind: 'text', apiKey: 'k1', options: {}, enabled: true },
        },
      });
      registry.registerText(mockTextProvider('openai-gpt4o'));
      const factory = new ProviderFactory(registry, config);
      expect(() => factory.validate()).toThrow('Default image provider "dalle3" is not configured or is disabled');
    });

    it('should throw when default image provider is disabled in config.providers', () => {
      const config = makeConfig({
        providers: {
          'openai-gpt4o': { kind: 'text', apiKey: 'k1', options: {}, enabled: true },
          'dalle3': { kind: 'image', apiKey: 'k2', options: {}, enabled: false },
        },
      });
      registry.registerText(mockTextProvider('openai-gpt4o'));
      const factory = new ProviderFactory(registry, config);
      expect(() => factory.validate()).toThrow('Default image provider "dalle3" is not configured or is disabled');
    });

    it('should throw when default template provider is configured but missing from config.providers', () => {
      const config = makeConfig({
        defaultTemplateProvider: 'openclaw',
        providers: {
          'openai-gpt4o': { kind: 'text', apiKey: 'k1', options: {}, enabled: true },
          'dalle3': { kind: 'image', apiKey: 'k2', options: {}, enabled: true },
        },
      });
      registry.registerText(mockTextProvider('openai-gpt4o'));
      registry.registerImage(mockImageProvider('dalle3'));
      const factory = new ProviderFactory(registry, config);
      expect(() => factory.validate()).toThrow('Default template provider "openclaw" is not configured or is disabled');
    });

    it('should throw when default template provider is configured but disabled', () => {
      const config = makeConfig({
        defaultTemplateProvider: 'openclaw',
        providers: {
          'openai-gpt4o': { kind: 'text', apiKey: 'k1', options: {}, enabled: true },
          'dalle3': { kind: 'image', apiKey: 'k2', options: {}, enabled: true },
          'openclaw': { kind: 'template', apiKey: 'k3', options: {}, enabled: false },
        },
      });
      registry.registerText(mockTextProvider('openai-gpt4o'));
      registry.registerImage(mockImageProvider('dalle3'));
      const factory = new ProviderFactory(registry, config);
      expect(() => factory.validate()).toThrow('Default template provider "openclaw" is not configured or is disabled');
    });

    it('should pass when all default providers are configured, enabled, and registered', () => {
      const config = makeConfig({
        defaultTemplateProvider: 'openclaw',
        providers: {
          'openai-gpt4o': { kind: 'text', apiKey: 'k1', options: {}, enabled: true },
          'dalle3': { kind: 'image', apiKey: 'k2', options: {}, enabled: true },
          'openclaw': { kind: 'template', apiKey: 'k3', options: {}, enabled: true },
        },
      });
      registry.registerText(mockTextProvider('openai-gpt4o'));
      registry.registerImage(mockImageProvider('dalle3'));
      registry.registerTemplate(mockTemplateProvider('openclaw'));

      const factory = new ProviderFactory(registry, config);
      expect(() => factory.validate()).not.toThrow();
    });

    it('should pass when no template provider is configured (optional)', () => {
      registry.registerText(mockTextProvider('openai-gpt4o'));
      registry.registerImage(mockImageProvider('dalle3'));

      const factory = new ProviderFactory(registry, makeConfig());
      expect(() => factory.validate()).not.toThrow();
    });
  });
});
