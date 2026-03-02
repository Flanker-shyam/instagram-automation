import axios from 'axios';
import { IImageProvider, ImageDimensions } from '../interfaces/image-provider.interface';
import { ImageResult } from '../../common/types';

/**
 * Free image provider using Pollinations.ai — no API key required.
 * Generates AI images via simple HTTP GET requests.
 * https://pollinations.ai
 */
export class PollinationsImageProvider implements IImageProvider {
  readonly kind = 'image' as const;
  private baseUrl = 'https://image.pollinations.ai/prompt';

  constructor(
    readonly id: string,
    _apiKey: string,
    private options: Record<string, unknown>,
  ) {}

  async generateImage(prompt: string, dimensions: ImageDimensions): Promise<ImageResult> {
    const encoded = encodeURIComponent(prompt);
    const url = `${this.baseUrl}/${encoded}?width=${dimensions.width}&height=${dimensions.height}&nologo=true`;

    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 60000, // Pollinations can be slow, 60s timeout
    });

    return {
      buffer: Buffer.from(response.data),
      mimeType: 'image/jpeg',
      width: dimensions.width,
      height: dimensions.height,
      altText: prompt.slice(0, 125),
    };
  }

  async generateBatch(prompts: string[], dimensions: ImageDimensions): Promise<ImageResult[]> {
    // Generate sequentially to avoid rate limits on free tier
    const results: ImageResult[] = [];
    for (const prompt of prompts) {
      results.push(await this.generateImage(prompt, dimensions));
    }
    return results;
  }

  supportsStyle(style: string): boolean {
    // Pollinations handles style via prompt text, so accept common styles
    return ['photographic', 'digital-art', 'artistic', 'vivid', 'natural'].includes(style);
  }
}
