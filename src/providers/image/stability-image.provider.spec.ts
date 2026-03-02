import { StabilityImageProvider } from './stability-image.provider';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

const b64Image = Buffer.from('stability-image-data').toString('base64');

function stabilityResponse(b64: string = b64Image) {
  return { data: { artifacts: [{ base64: b64 }] } };
}

describe('StabilityImageProvider', () => {
  beforeEach(() => jest.clearAllMocks());

  it('should have correct id and kind', () => {
    const provider = new StabilityImageProvider('stability-sdxl', 'key', {});
    expect(provider.id).toBe('stability-sdxl');
    expect(provider.kind).toBe('image');
  });

  describe('generateImage', () => {
    it('should call Stability API with correct parameters', async () => {
      const provider = new StabilityImageProvider('stability-sdxl', 'my-key', {
        engineId: 'stable-diffusion-xl-1024-v1-0',
        style: 'cinematic',
      });
      mockedAxios.post.mockResolvedValue(stabilityResponse());

      await provider.generateImage('a mountain', { width: 1080, height: 1080 });

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://api.stability.ai/v1/generation/stable-diffusion-xl-1024-v1-0/text-to-image',
        {
          text_prompts: [{ text: 'a mountain', weight: 1 }],
          cfg_scale: 7,
          height: 1080,
          width: 1080,
          samples: 1,
          steps: 30,
          style_preset: 'cinematic',
        },
        {
          headers: {
            Authorization: 'Bearer my-key',
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
        },
      );
    });

    it('should use default engine and style when not specified', async () => {
      const provider = new StabilityImageProvider('stability', 'key', {});
      mockedAxios.post.mockResolvedValue(stabilityResponse());

      await provider.generateImage('test', { width: 1080, height: 1080 });

      const url = mockedAxios.post.mock.calls[0][0];
      const body = mockedAxios.post.mock.calls[0][1] as any;
      expect(url).toContain('stable-diffusion-xl-1024-v1-0');
      expect(body.style_preset).toBe('photographic');
    });

    it('should return properly structured ImageResult', async () => {
      const provider = new StabilityImageProvider('stability', 'key', {});
      mockedAxios.post.mockResolvedValue(stabilityResponse());

      const result = await provider.generateImage('a sunset', { width: 1080, height: 1350 });

      expect(result).toEqual({
        buffer: Buffer.from(b64Image, 'base64'),
        mimeType: 'image/png',
        width: 1080,
        height: 1350,
        altText: 'a sunset',
      });
    });

    it('should truncate altText to 125 characters', async () => {
      const provider = new StabilityImageProvider('stability', 'key', {});
      mockedAxios.post.mockResolvedValue(stabilityResponse());
      const longPrompt = 'y'.repeat(200);

      const result = await provider.generateImage(longPrompt, { width: 1080, height: 1080 });

      expect(result.altText).toHaveLength(125);
    });

    it('should throw when no artifacts returned', async () => {
      const provider = new StabilityImageProvider('stability', 'key', {});
      mockedAxios.post.mockResolvedValue({ data: { artifacts: [] } });

      await expect(
        provider.generateImage('test', { width: 1080, height: 1080 }),
      ).rejects.toThrow('Stability AI returned no image data');
    });

    it('should throw when artifacts is undefined', async () => {
      const provider = new StabilityImageProvider('stability', 'key', {});
      mockedAxios.post.mockResolvedValue({ data: {} });

      await expect(
        provider.generateImage('test', { width: 1080, height: 1080 }),
      ).rejects.toThrow('Stability AI returned no image data');
    });

    it('should propagate HTTP errors', async () => {
      const provider = new StabilityImageProvider('stability', 'key', {});
      mockedAxios.post.mockRejectedValue(new Error('Request failed with status code 500'));

      await expect(
        provider.generateImage('test', { width: 1080, height: 1080 }),
      ).rejects.toThrow('Request failed with status code 500');
    });
  });

  describe('generateBatch', () => {
    it('should generate images for each prompt', async () => {
      const provider = new StabilityImageProvider('stability', 'key', {});
      mockedAxios.post.mockResolvedValue(stabilityResponse());

      const results = await provider.generateBatch(
        ['p1', 'p2'],
        { width: 1080, height: 1080 },
      );

      expect(results).toHaveLength(2);
      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    });

    it('should return empty array for empty prompts', async () => {
      const provider = new StabilityImageProvider('stability', 'key', {});

      const results = await provider.generateBatch([], { width: 1080, height: 1080 });
      expect(results).toEqual([]);
    });
  });

  describe('supportsStyle', () => {
    const provider = new StabilityImageProvider('stability', 'key', {});

    it.each([
      'photographic', 'analog-film', 'anime', 'cinematic',
      'comic-book', 'digital-art', 'fantasy-art', 'line-art',
      'neon-punk', 'origami', '3d-model', 'pixel-art',
    ])('should support "%s" style', (style) => {
      expect(provider.supportsStyle(style)).toBe(true);
    });

    it.each(['vivid', 'natural', 'unknown'])(
      'should not support "%s" style',
      (style) => {
        expect(provider.supportsStyle(style)).toBe(false);
      },
    );
  });
});
