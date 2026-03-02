import { Injectable } from '@nestjs/common';
import * as sharp from 'sharp';
import { ProviderFactory } from '../providers/provider-factory';
import {
  ContentPlan,
  CaptionResult,
  ImageResult,
  CarouselPlan,
  ContentStyle,
} from '../common/types';
import {
  INSTAGRAM_LIMITS,
  VALID_IMAGE_DIMENSIONS,
} from '../common/constants';

@Injectable()
export class ContentStrategyService {
  constructor(private readonly providerFactory: ProviderFactory) {}

  async planContent(
    topic: string,
    postType: 'single' | 'carousel' | 'auto',
    style: ContentStyle = { tone: 'professional' },
  ): Promise<ContentPlan> {
    const textProvider = this.providerFactory.getTextProvider();
    const imageProvider = this.providerFactory.getImageProvider();

    // Decide post type if auto
    let resolvedType: 'single' | 'carousel' = 'single';
    if (postType === 'auto') {
      const complexity = await textProvider.analyzeTopicComplexity(topic);
      resolvedType = complexity === 'complex' ? 'carousel' : 'single';
    } else {
      resolvedType = postType;
    }

    // Generate caption
    const captionResult = await textProvider.generateCaption(topic, style);
    const caption = captionResult.caption.slice(0, INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);

    // Generate hashtags
    const hashtags = await textProvider.generateHashtags(topic, INSTAGRAM_LIMITS.MAX_HASHTAGS);

    // Generate images
    const imageCount =
      resolvedType === 'single'
        ? INSTAGRAM_LIMITS.SINGLE_IMAGE_COUNT
        : Math.min(5, INSTAGRAM_LIMITS.MAX_CAROUSEL_IMAGES); // default 5 slides

    const dimensions = VALID_IMAGE_DIMENSIONS[0]; // 1080x1080 square default
    const prompts = this.buildImagePrompts(topic, imageCount, style);
    const rawImages = await imageProvider.generateBatch(prompts, dimensions);

    // Resize to exact Instagram dimensions
    const images = await Promise.all(
      rawImages.map((img) => this.ensureDimensions(img, dimensions.width, dimensions.height)),
    );

    return {
      postType: resolvedType,
      caption,
      callToAction: captionResult.callToAction,
      images,
      suggestedHashtags: hashtags.slice(0, INSTAGRAM_LIMITS.MAX_HASHTAGS),
    };
  }

  async planCarousel(
    topic: string,
    slideCount: number = 5,
    style: ContentStyle = { tone: 'professional' },
  ): Promise<CarouselPlan> {
    const textProvider = this.providerFactory.getTextProvider();
    const imageProvider = this.providerFactory.getImageProvider();

    const count = Math.min(
      Math.max(slideCount, INSTAGRAM_LIMITS.MIN_CAROUSEL_IMAGES),
      INSTAGRAM_LIMITS.MAX_CAROUSEL_IMAGES,
    );

    const captionResult = await textProvider.generateCaption(topic, style);
    const dimensions = VALID_IMAGE_DIMENSIONS[0];
    const prompts = this.buildImagePrompts(topic, count, style);
    const rawImages = await imageProvider.generateBatch(prompts, dimensions);

    const images = await Promise.all(
      rawImages.map((img) => this.ensureDimensions(img, dimensions.width, dimensions.height)),
    );

    const slides = images.map((image, index) => ({
      index,
      headline: `${topic} — Part ${index + 1}`,
      bodyText: '',
      image,
    }));

    return {
      slides,
      caption: captionResult.caption.slice(0, INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH),
      callToAction: captionResult.callToAction,
    };
  }

  async generateCaption(topic: string, style: ContentStyle): Promise<CaptionResult> {
    const textProvider = this.providerFactory.getTextProvider();
    const result = await textProvider.generateCaption(topic, style);
    result.caption = result.caption.slice(0, INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH);
    return result;
  }

  async generateImages(
    topic: string,
    count: number,
    style: ContentStyle,
  ): Promise<ImageResult[]> {
    const imageProvider = this.providerFactory.getImageProvider();
    const dimensions = VALID_IMAGE_DIMENSIONS[0];
    const prompts = this.buildImagePrompts(topic, count, style);
    const rawImages = await imageProvider.generateBatch(prompts, dimensions);
    return Promise.all(
      rawImages.map((img) => this.ensureDimensions(img, dimensions.width, dimensions.height)),
    );
  }

  private buildImagePrompts(topic: string, count: number, style: ContentStyle): string[] {
    const styleDesc = style.tone || 'professional';
    return Array.from({ length: count }, (_, i) =>
      count === 1
        ? `Instagram post image about "${topic}", ${styleDesc} style, high quality, 1080x1080`
        : `Instagram carousel slide ${i + 1} of ${count} about "${topic}", ${styleDesc} style, high quality, 1080x1080`,
    );
  }

  private async ensureDimensions(
    image: ImageResult,
    width: number,
    height: number,
  ): Promise<ImageResult> {
    if (image.width === width && image.height === height) return image;

    const resized = await sharp(image.buffer)
      .resize(width, height, { fit: 'cover' })
      .jpeg({ quality: 90 })
      .toBuffer();

    return {
      buffer: resized,
      mimeType: 'image/jpeg',
      width,
      height,
      altText: image.altText,
    };
  }
}
