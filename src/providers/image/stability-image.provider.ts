import axios from 'axios';
import { IImageProvider, ImageDimensions } from '../interfaces/image-provider.interface';
import { ImageResult } from '../../common/types';

export class StabilityImageProvider implements IImageProvider {
  readonly kind = 'image' as const;
  private apiKey: string;
  private baseUrl = 'https://api.stability.ai/v1/generation';

  constructor(
    readonly id: string,
    apiKey: string,
    private options: Record<string, unknown>,
  ) {
    this.apiKey = apiKey;
  }

  async generateImage(prompt: string, dimensions: ImageDimensions): Promise<ImageResult> {
    const engineId = (this.options.engineId as string) || 'stable-diffusion-xl-1024-v1-0';
    const style = (this.options.style as string) || 'photographic';

    const response = await axios.post(
      `${this.baseUrl}/${engineId}/text-to-image`,
      {
        text_prompts: [{ text: prompt, weight: 1 }],
        cfg_scale: 7,
        height: dimensions.height,
        width: dimensions.width,
        samples: 1,
        steps: 30,
        style_preset: style,
      },
      {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
      },
    );

    const artifact = response.data.artifacts?.[0];
    if (!artifact) throw new Error('Stability AI returned no image data');

    return {
      buffer: Buffer.from(artifact.base64, 'base64'),
      mimeType: 'image/png',
      width: dimensions.width,
      height: dimensions.height,
      altText: prompt.slice(0, 125),
    };
  }

  async generateBatch(prompts: string[], dimensions: ImageDimensions): Promise<ImageResult[]> {
    return Promise.all(prompts.map((p) => this.generateImage(p, dimensions)));
  }

  supportsStyle(style: string): boolean {
    return [
      'photographic', 'analog-film', 'anime', 'cinematic',
      'comic-book', 'digital-art', 'fantasy-art', 'line-art',
      'neon-punk', 'origami', '3d-model', 'pixel-art',
    ].includes(style);
  }
}
