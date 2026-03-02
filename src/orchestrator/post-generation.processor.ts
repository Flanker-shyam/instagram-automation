import { Process, Processor } from '@nestjs/bull';
import { Job } from 'bull';
import { ContentStrategyService } from '../content-strategy/content-strategy.service';
import { OptimizationService } from '../optimization/optimization.service';
import { InstagramPublisherService } from '../instagram/instagram-publisher.service';
import { PostRecordRepository } from '../database/post-record.repository';
import { PostCommand, ContentStyle } from '../common/types';
import {
  PostStatusEnum,
  QUEUE_CONFIG,
  RETRY_CONFIG,
} from '../common/constants';

@Processor(QUEUE_CONFIG.POST_GENERATION_QUEUE)
export class PostGenerationProcessor {
  constructor(
    private readonly contentStrategy: ContentStrategyService,
    private readonly optimization: OptimizationService,
    private readonly publisher: InstagramPublisherService,
    private readonly postRepo: PostRecordRepository,
  ) {}

  @Process({ name: 'generate-post', concurrency: QUEUE_CONFIG.MAX_CONCURRENCY })
  async handlePostGeneration(job: Job<{ recordId: string; command: PostCommand }>) {
    const { recordId, command } = job.data;

    try {
      // Step 1: Generate content
      await this.postRepo.updateStatus(recordId, PostStatusEnum.GENERATING);
      const style: ContentStyle = {
        tone: (command.style as ContentStyle['tone']) || 'professional',
      };

      const plan = await this.withRetry(() =>
        this.contentStrategy.planContent(command.topic, command.postType, style),
      );

      // Step 2: Optimize
      await this.postRepo.updateStatus(recordId, PostStatusEnum.OPTIMIZING);
      const optimized = await this.withRetry(() =>
        this.optimization.optimize(plan),
      );

      // Update record with generated content
      await this.postRepo.updateResult(recordId, {
        caption: optimized.caption,
        hashtags: optimized.hashtags,
      });

      // Step 3: Check idempotency
      const record = await this.postRepo.findById(recordId);
      if (record?.instagramPostId) {
        // Already published, skip
        return;
      }

      // Step 4: Publish
      await this.postRepo.updateStatus(recordId, PostStatusEnum.PUBLISHING);
      const result = optimized.images.length === 1
        ? await this.publisher.publishSingle(optimized, command.chatId)
        : await this.publisher.publishCarousel(optimized, command.chatId);

      if (result.success) {
        await this.postRepo.updateResult(recordId, {
          instagramPostId: result.postId,
          permalink: result.permalink,
        });
        await this.postRepo.updateStatus(recordId, PostStatusEnum.PUBLISHED);
      } else {
        await this.postRepo.updateStatus(recordId, PostStatusEnum.FAILED, result.error);
      }
    } catch (error) {
      await this.postRepo.updateStatus(recordId, PostStatusEnum.FAILED, error.message);
      throw error; // Let BullMQ handle the failure
    }
  }

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    let lastError: Error;

    for (let attempt = 0; attempt <= RETRY_CONFIG.MAX_RETRIES; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (attempt < RETRY_CONFIG.MAX_RETRIES) {
          const delay = RETRY_CONFIG.BACKOFF_DELAYS_MS[attempt] || 16000;
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    throw lastError!;
  }
}
