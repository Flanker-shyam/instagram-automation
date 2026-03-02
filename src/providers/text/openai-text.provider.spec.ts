import { OpenAITextProvider } from './openai-text.provider';
import { ContentStyle } from '../../common/types';

const mockCreate = jest.fn();

jest.mock('openai', () => {
  const MockOpenAI = jest.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } },
  }));
  // Support both `import OpenAI from 'openai'` (default) and `require('openai')`
  return { __esModule: true, default: MockOpenAI, OpenAI: MockOpenAI };
});

function chatResponse(content: string) {
  return { choices: [{ message: { content } }] };
}

const style: ContentStyle = { tone: 'professional' };

describe('OpenAITextProvider', () => {
  beforeEach(() => jest.clearAllMocks());

  it('should have correct id and kind', () => {
    const provider = new OpenAITextProvider('openai-gpt4o', 'key', {});
    expect(provider.id).toBe('openai-gpt4o');
    expect(provider.kind).toBe('text');
  });

  describe('generateCaption', () => {
    it('should call OpenAI with correct parameters and return parsed result', async () => {
      const provider = new OpenAITextProvider('openai-gpt4o', 'key', { model: 'gpt-4o' });
      mockCreate.mockResolvedValue(
        chatResponse(
          JSON.stringify({
            caption: 'Great caption about AI',
            callToAction: 'Follow us!',
            hooks: ['Hook 1', 'Hook 2', 'Hook 3'],
          }),
        ),
      );

      const result = await provider.generateCaption('AI trends', style);

      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'gpt-4o',
          response_format: { type: 'json_object' },
          max_tokens: 1000,
        }),
      );
      expect(result).toEqual({
        caption: 'Great caption about AI',
        callToAction: 'Follow us!',
        hooks: ['Hook 1', 'Hook 2', 'Hook 3'],
      });
    });

    it('should truncate caption to 2000 characters', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      const longCaption = 'x'.repeat(3000);
      mockCreate.mockResolvedValue(
        chatResponse(JSON.stringify({ caption: longCaption, callToAction: 'CTA', hooks: [] })),
      );

      const result = await provider.generateCaption('topic', style);
      expect(result.caption).toHaveLength(2000);
    });

    it('should provide defaults for missing fields', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue(chatResponse('{}'));

      const result = await provider.generateCaption('topic', style);
      expect(result.caption).toBe('');
      expect(result.callToAction).toBe('Follow for more!');
      expect(result.hooks).toEqual([]);
    });

    it('should handle empty response content', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue({ choices: [{ message: { content: null } }] });

      const result = await provider.generateCaption('topic', style);
      expect(result.caption).toBe('');
      expect(result.callToAction).toBe('Follow for more!');
    });

    it('should include topic and style tone in the prompt', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue(
        chatResponse(JSON.stringify({ caption: 'c', callToAction: 'cta', hooks: [] })),
      );

      await provider.generateCaption('blockchain', { tone: 'bold' });

      const messages = mockCreate.mock.calls[0][0].messages;
      expect(messages[0].content).toContain('bold');
      expect(messages[1].content).toContain('blockchain');
    });

    it('should propagate SDK errors', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockRejectedValue(new Error('API rate limit'));

      await expect(provider.generateCaption('topic', style)).rejects.toThrow('API rate limit');
    });
  });

  describe('generateHashtags', () => {
    it('should return parsed hashtags from API response', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue(
        chatResponse(JSON.stringify({ hashtags: ['#ai', '#tech', '#future'] })),
      );

      const result = await provider.generateHashtags('AI', 3);
      expect(result).toEqual(['#ai', '#tech', '#future']);
    });

    it('should limit hashtags to requested count', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue(
        chatResponse(JSON.stringify({ hashtags: ['#a', '#b', '#c', '#d', '#e'] })),
      );

      const result = await provider.generateHashtags('topic', 2);
      expect(result).toHaveLength(2);
    });

    it('should return empty array when no hashtags in response', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue(chatResponse('{}'));

      const result = await provider.generateHashtags('topic', 5);
      expect(result).toEqual([]);
    });

    it('should include count in the prompt', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue(chatResponse(JSON.stringify({ hashtags: [] })));

      await provider.generateHashtags('topic', 15);

      const messages = mockCreate.mock.calls[0][0].messages;
      expect(messages[1].content).toContain('15');
    });
  });

  describe('analyzeTopicComplexity', () => {
    it.each(['simple', 'moderate', 'complex'] as const)(
      'should return "%s" complexity',
      async (complexity) => {
        const provider = new OpenAITextProvider('test', 'key', {});
        mockCreate.mockResolvedValue(chatResponse(JSON.stringify({ complexity })));

        const result = await provider.analyzeTopicComplexity('some topic');
        expect(result).toBe(complexity);
      },
    );

    it('should default to "simple" when complexity field is missing', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue(chatResponse('{}'));

      const result = await provider.analyzeTopicComplexity('topic');
      expect(result).toBe('simple');
    });

    it('should include topic in the prompt', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue(chatResponse(JSON.stringify({ complexity: 'simple' })));

      await provider.analyzeTopicComplexity('quantum computing');

      const messages = mockCreate.mock.calls[0][0].messages;
      expect(messages[1].content).toContain('quantum computing');
    });
  });

  describe('model configuration', () => {
    it('should use custom model from options', async () => {
      const provider = new OpenAITextProvider('test', 'key', { model: 'gpt-4o-mini' });
      mockCreate.mockResolvedValue(
        chatResponse(JSON.stringify({ caption: 'c', callToAction: 'cta', hooks: [] })),
      );

      await provider.generateCaption('topic', style);
      expect(mockCreate.mock.calls[0][0].model).toBe('gpt-4o-mini');
    });

    it('should default to gpt-4o when model not specified', async () => {
      const provider = new OpenAITextProvider('test', 'key', {});
      mockCreate.mockResolvedValue(
        chatResponse(JSON.stringify({ caption: 'c', callToAction: 'cta', hooks: [] })),
      );

      await provider.generateCaption('topic', style);
      expect(mockCreate.mock.calls[0][0].model).toBe('gpt-4o');
    });
  });
});
