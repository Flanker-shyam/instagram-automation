import { DalleImageProvider } from './dalle-image.provider';

const mockGenerate = jest.fn();

jest.mock('openai', () => {
  const MockOpenAI = jest.fn().mockImplementation(() => ({
    images: { generate: mockGenerate },
  }));
  return { __esModule: true, default: MockOpenAI, OpenAI: MockOpenAI };
});

const b64Image = Buffer.from('fake-image-data').toString('base64');

function imageResponse(b64: string = b64Image) {
  return { data: [{ b64_json: b64 }] };
}

describe('DalleImageProvider', () => {
  beforeEach(() => jest.clearAllMocks());

  it('should have correct id and kind', () => {
    const provider = new DalleImageProvider('dalle3', 'key', {});
    expect(provider.id).toBe('dalle3');
    expect(provider.kind).toBe('image');
  });

  describe('generateImage', () => {
    it('should call OpenAI images API with correct parameters for square', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});
      mockGenerate.mockResolvedValue(imageResponse());

      await provider.generateImage('a sunset', { width: 1080, height: 1080 });

      expect(mockGenerate).toHaveBeenCalledWith({
        model: 'dall-e-3',
        prompt: 'a sunset',
        n: 1,
        size: '1024x1024',
        response_format: 'b64_json',
      });
    });

    it('should map portrait dimensions to 1024x1792', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});
      mockGenerate.mockResolvedValue(imageResponse());

      await provider.generateImage('portrait', { width: 1080, height: 1350 });

      expect(mockGenerate).toHaveBeenCalledWith(
        expect.objectContaining({ size: '1024x1792' }),
      );
    });

    it('should map landscape dimensions to 1792x1024', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});
      mockGenerate.mockResolvedValue(imageResponse());

      await provider.generateImage('landscape', { width: 1080, height: 608 });

      expect(mockGenerate).toHaveBeenCalledWith(
        expect.objectContaining({ size: '1792x1024' }),
      );
    });

    it('should return properly structured ImageResult', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});
      mockGenerate.mockResolvedValue(imageResponse());

      const result = await provider.generateImage('a sunset', { width: 1080, height: 1080 });

      expect(result).toEqual({
        buffer: Buffer.from(b64Image, 'base64'),
        mimeType: 'image/png',
        width: 1080,
        height: 1080,
        altText: 'a sunset',
      });
    });

    it('should truncate altText to 125 characters', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});
      mockGenerate.mockResolvedValue(imageResponse());
      const longPrompt = 'x'.repeat(200);

      const result = await provider.generateImage(longPrompt, { width: 1080, height: 1080 });

      expect(result.altText).toHaveLength(125);
    });

    it('should throw when no image data returned', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});
      mockGenerate.mockResolvedValue({ data: [{}] });

      await expect(
        provider.generateImage('test', { width: 1080, height: 1080 }),
      ).rejects.toThrow('DALL·E 3 returned no image data');
    });

    it('should throw when data array is empty', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});
      mockGenerate.mockResolvedValue({ data: [] });

      await expect(
        provider.generateImage('test', { width: 1080, height: 1080 }),
      ).rejects.toThrow('DALL·E 3 returned no image data');
    });

    it('should propagate SDK errors', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});
      mockGenerate.mockRejectedValue(new Error('Rate limited'));

      await expect(
        provider.generateImage('test', { width: 1080, height: 1080 }),
      ).rejects.toThrow('Rate limited');
    });
  });

  describe('generateBatch', () => {
    it('should generate images for each prompt', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});
      mockGenerate.mockResolvedValue(imageResponse());

      const results = await provider.generateBatch(
        ['prompt1', 'prompt2', 'prompt3'],
        { width: 1080, height: 1080 },
      );

      expect(results).toHaveLength(3);
      expect(mockGenerate).toHaveBeenCalledTimes(3);
    });

    it('should return empty array for empty prompts', async () => {
      const provider = new DalleImageProvider('dalle3', 'key', {});

      const results = await provider.generateBatch([], { width: 1080, height: 1080 });
      expect(results).toEqual([]);
    });
  });

  describe('supportsStyle', () => {
    it.each(['vivid', 'natural', 'photographic', 'artistic'])(
      'should support "%s" style',
      (s) => {
        const provider = new DalleImageProvider('dalle3', 'key', {});
        expect(provider.supportsStyle(s)).toBe(true);
      },
    );

    it.each(['anime', 'pixel-art', 'unknown'])(
      'should not support "%s" style',
      (s) => {
        const provider = new DalleImageProvider('dalle3', 'key', {});
        expect(provider.supportsStyle(s)).toBe(false);
      },
    );
  });
});
