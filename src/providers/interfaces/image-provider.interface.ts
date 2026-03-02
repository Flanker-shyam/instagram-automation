import { ImageResult } from '../../common/types';

export type ImageDimensions = { width: number; height: number };

export interface IImageProvider {
  readonly id: string;
  readonly kind: 'image';

  generateImage(prompt: string, dimensions: ImageDimensions): Promise<ImageResult>;
  generateBatch(prompts: string[], dimensions: ImageDimensions): Promise<ImageResult[]>;
  supportsStyle(style: string): boolean;
}

export const IMAGE_PROVIDER = Symbol('IMAGE_PROVIDER');
