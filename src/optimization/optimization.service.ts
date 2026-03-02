import { Injectable } from '@nestjs/common';
import { ProviderFactory } from '../providers/provider-factory';
import {
  ContentPlan,
  OptimizedContent,
  HashtagSet,
} from '../common/types';
import { INSTAGRAM_LIMITS } from '../common/constants';

@Injectable()
export class OptimizationService {
  constructor(private readonly providerFactory: ProviderFactory) {}

  async optimize(plan: ContentPlan): Promise<OptimizedContent> {
    const hashtags = await this.researchHashtags(plan.suggestedHashtags.join(', '), INSTAGRAM_LIMITS.MAX_HASHTAGS);

    const selectedHashtags = [
      ...hashtags.trending.slice(0, 5),
      ...hashtags.primary.slice(0, 15),
      ...hashtags.secondary.slice(0, 10),
    ].slice(0, INSTAGRAM_LIMITS.MAX_HASHTAGS);

    const formattedCaption = this.formatCaption(plan.caption, plan.callToAction);

    // Ensure combined length fits
    const hashtagStr = selectedHashtags.join(' ');
    const maxCaptionLen = INSTAGRAM_LIMITS.MAX_CAPTION_LENGTH - hashtagStr.length - 4; // 4 for "\n\n" separators
    const trimmedCaption = formattedCaption.slice(0, Math.max(maxCaptionLen, 100));

    const bestPostTime = await this.getBestPostTime();

    return {
      caption: trimmedCaption,
      hashtags: selectedHashtags,
      bestPostTime,
      estimatedReach: this.estimateReach(selectedHashtags),
      images: plan.images,
    };
  }

  async researchHashtags(topic: string, count: number): Promise<HashtagSet> {
    const textProvider = this.providerFactory.getTextProvider();
    const allHashtags = await textProvider.generateHashtags(topic, count);

    // Split into categories (roughly: first third trending, second third primary, rest secondary)
    const third = Math.ceil(allHashtags.length / 3);
    return {
      trending: allHashtags.slice(0, third),
      primary: allHashtags.slice(third, third * 2),
      secondary: allHashtags.slice(third * 2),
    };
  }

  async getBestPostTime(timezone: string = 'UTC'): Promise<Date> {
    // Best posting times for Instagram: Tue-Thu 9-11 AM
    const now = new Date();
    const bestHour = 10; // 10 AM
    const target = new Date(now);

    // Find next Tuesday, Wednesday, or Thursday
    const day = target.getDay();
    const daysUntilBest = [2, 3, 4] // Tue, Wed, Thu
      .map((d) => ((d - day + 7) % 7) || 7)
      .sort((a, b) => a - b)[0];

    target.setDate(target.getDate() + daysUntilBest);
    target.setHours(bestHour, 0, 0, 0);

    // Ensure within 7 days
    const maxDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    return target <= maxDate ? target : new Date(now.getTime() + 24 * 60 * 60 * 1000);
  }

  private formatCaption(caption: string, callToAction: string): string {
    const hook = caption.split(/[.!\n]/)[0]?.trim() || caption.slice(0, 100);
    const body = caption.length > hook.length ? caption.slice(hook.length).trim() : '';

    const parts = [
      `${hook} 🔥`,
      '',
      body ? `${body}` : '',
      '',
      `👉 ${callToAction || 'Follow for more!'}`,
    ].filter(Boolean);

    return parts.join('\n');
  }

  private estimateReach(hashtags: string[]): 'low' | 'medium' | 'high' {
    if (hashtags.length >= 20) return 'high';
    if (hashtags.length >= 10) return 'medium';
    return 'low';
  }
}
