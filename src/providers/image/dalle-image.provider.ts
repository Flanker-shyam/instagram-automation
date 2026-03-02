import OpenAI from 'openai';
import { IImageProvider, ImageDimensions } from '../interfaces/image-provider.interface';
import { ImageResult } from '../../common/types';

export class DalleImageProvider implements IImageProvider {
  readonly kind = 'image' as const;
  private client: OpenAI;

  constructor(
    readonly id: string,
    apiKey: string,
    private options: Record<string, unknown>,
  ) {
    this.client = new OpenAI({ apiKey });
  }

  async generateImage(prompt: string, dimensions: ImageDimensions): Promise<ImageResult> {
    const size = this.mapDimensionsToSize(dimensions);

    const response = await this.client.images.generate({
      model: 'dall-e-3',
      prompt,
      n: 1,
      size,
      response_format: 'b64_json',
    });

    const b64 = response.data[0]?.b64_json;
    if (!b64) throw new Error('DALL·E 3 returned no image data');

    return {
      buffer: Buffer.from(b64, 'base64'),
      mimeType: 'image/png',
      width: dimensions.width,
      height: dimensions.height,
      altText: prompt.slice(0, 125),
    };
  }

  async generateBatch(prompts: string[], dimensions: ImageDimensions): Promise<ImageResult[]> {
    // DALL·E 3 only supports n=1, so we generate sequentially
    return Promise.all(prompts.map((p) => this.generateImage(p, dimensions)));
  }

  supportsStyle(style: string): boolean {
    return ['vivid', 'natural', 'photographic', 'artistic'].includes(style);
  }

  private mapDimensionsToSize(dim: ImageDimensions): '1024x1024' | '1024x1792' | '1792x1024' {
    // Map Instagram dimensions to DALL·E supported sizes
    if (dim.height > dim.width) return '1024x1792'; // portrait
    if (dim.width > dim.height) return '1792x1024'; // landscape
    return '1024x1024'; // square
  }
}
