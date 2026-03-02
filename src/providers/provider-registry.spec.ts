import { ProviderRegistry } from './provider-registry';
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

describe('ProviderRegistry', () => {
  let registry: ProviderRegistry;

  beforeEach(() => {
    registry = new ProviderRegistry();
  });

  describe('text providers', () => {
    it('should register and retrieve a text provider', () => {
      const provider = mockTextProvider('openai-gpt4o');
      registry.registerText(provider);
      expect(registry.getText('openai-gpt4o')).toBe(provider);
    });

    it('should list all registered text providers', () => {
      const p1 = mockTextProvider('openai-gpt4o');
      const p2 = mockTextProvider('anthropic-claude');
      registry.registerText(p1);
      registry.registerText(p2);

      const list = registry.listText();
      expect(list).toHaveLength(2);
      expect(list).toContain(p1);
      expect(list).toContain(p2);
    });

    it('should throw when getting an unregistered text provider', () => {
      expect(() => registry.getText('nonexistent')).toThrow(
        'Text provider "nonexistent" not found in registry',
      );
    });

    it('should overwrite a provider registered with the same id', () => {
      const p1 = mockTextProvider('openai-gpt4o');
      const p2 = mockTextProvider('openai-gpt4o');
      registry.registerText(p1);
      registry.registerText(p2);

      expect(registry.getText('openai-gpt4o')).toBe(p2);
      expect(registry.listText()).toHaveLength(1);
    });
  });

  describe('image providers', () => {
    it('should register and retrieve an image provider', () => {
      const provider = mockImageProvider('dalle3');
      registry.registerImage(provider);
      expect(registry.getImage('dalle3')).toBe(provider);
    });

    it('should list all registered image providers', () => {
      const p1 = mockImageProvider('dalle3');
      const p2 = mockImageProvider('stability-sdxl');
      registry.registerImage(p1);
      registry.registerImage(p2);

      const list = registry.listImage();
      expect(list).toHaveLength(2);
      expect(list).toContain(p1);
      expect(list).toContain(p2);
    });

    it('should throw when getting an unregistered image provider', () => {
      expect(() => registry.getImage('nonexistent')).toThrow(
        'Image provider "nonexistent" not found in registry',
      );
    });
  });

  describe('template providers', () => {
    it('should register and retrieve a template provider', () => {
      const provider = mockTemplateProvider('openclaw');
      registry.registerTemplate(provider);
      expect(registry.getTemplate('openclaw')).toBe(provider);
    });

    it('should list all registered template providers', () => {
      const p1 = mockTemplateProvider('openclaw');
      const p2 = mockTemplateProvider('canva');
      registry.registerTemplate(p1);
      registry.registerTemplate(p2);

      const list = registry.listTemplate();
      expect(list).toHaveLength(2);
      expect(list).toContain(p1);
      expect(list).toContain(p2);
    });

    it('should throw when getting an unregistered template provider', () => {
      expect(() => registry.getTemplate('nonexistent')).toThrow(
        'Template provider "nonexistent" not found in registry',
      );
    });
  });

  describe('error messages include available providers', () => {
    it('should list available text providers in the error message', () => {
      registry.registerText(mockTextProvider('openai-gpt4o'));
      registry.registerText(mockTextProvider('anthropic-claude'));

      expect(() => registry.getText('missing')).toThrow(
        'Available: [openai-gpt4o, anthropic-claude]',
      );
    });

    it('should list available image providers in the error message', () => {
      registry.registerImage(mockImageProvider('dalle3'));

      expect(() => registry.getImage('missing')).toThrow(
        'Available: [dalle3]',
      );
    });

    it('should show empty available list when no providers registered', () => {
      expect(() => registry.getTemplate('missing')).toThrow('Available: []');
    });
  });

  describe('empty registry', () => {
    it('should return empty arrays for list methods on fresh registry', () => {
      expect(registry.listText()).toEqual([]);
      expect(registry.listImage()).toEqual([]);
      expect(registry.listTemplate()).toEqual([]);
    });
  });
});
