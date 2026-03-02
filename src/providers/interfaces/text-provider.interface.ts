import { CaptionResult, ContentStyle } from '../../common/types';

export interface ITextProvider {
  readonly id: string;
  readonly kind: 'text';

  generateCaption(topic: string, style: ContentStyle): Promise<CaptionResult>;
  generateHashtags(topic: string, count: number): Promise<string[]>;
  analyzeTopicComplexity(topic: string): Promise<'simple' | 'moderate' | 'complex'>;
}

export const TEXT_PROVIDER = Symbol('TEXT_PROVIDER');
