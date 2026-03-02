import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { PostCommand, PostResult, PostStatus } from '../common/types';
import { PostRecordRepository } from '../database/post-record.repository';
import {
  PostStatusEnum,
  QUEUE_CONFIG,
  TOPIC_MAX_LENGTH,
} from '../common/constants';

@Injectable()
export class OrchestratorService {
  constructor(
    @InjectQueue(QUEUE_CONFIG.POST_GENERATION_QUEUE)
    private readonly postQueue: Queue,
    private readonly postRepo: PostRecordRepository,
  ) {}

  async createPost(command: PostCommand): Promise<PostResult> {
    // Validate input
    this.validateCommand(command);

    // Create record
    const record = await this.postRepo.create({
      chatId: command.chatId,
      topic: command.topic,
      postType: command.postType === 'auto' ? 'single' : command.postType,
      scheduledAt: command.scheduleAt || null,
    });

    // Enqueue job
    const jobOptions: any = {};
    if (command.scheduleAt && command.scheduleAt > new Date()) {
      const delay = command.scheduleAt.getTime() - Date.now();
      jobOptions.delay = delay;
      await this.postRepo.updateStatus(record.id, PostStatusEnum.SCHEDULED);
    }

    await this.postQueue.add(
      'generate-post',
      {
        recordId: record.id,
        command,
      },
      jobOptions,
    );

    return {
      jobId: record.id,
      status: command.scheduleAt ? 'scheduled' : 'queued',
    };
  }

  async getPostStatus(jobId: string): Promise<PostStatus> {
    const record = await this.postRepo.findById(jobId);
    if (!record) {
      return { jobId, stage: 'failed', progress: 0 };
    }

    const stageMap: Record<string, PostStatus['stage']> = {
      [PostStatusEnum.QUEUED]: 'queued',
      [PostStatusEnum.GENERATING]: 'generating_text',
      [PostStatusEnum.OPTIMIZING]: 'optimizing',
      [PostStatusEnum.PUBLISHING]: 'publishing',
      [PostStatusEnum.PUBLISHED]: 'done',
      [PostStatusEnum.FAILED]: 'failed',
      [PostStatusEnum.SCHEDULED]: 'queued',
    };

    const progressMap: Record<string, number> = {
      queued: 0,
      generating: 25,
      optimizing: 50,
      publishing: 75,
      published: 100,
      failed: 0,
      scheduled: 0,
    };

    return {
      jobId,
      stage: stageMap[record.status] || 'failed',
      progress: progressMap[record.status] || 0,
      result: record.status === PostStatusEnum.PUBLISHED
        ? { jobId, status: 'published', permalink: record.permalink || undefined }
        : undefined,
    };
  }

  async cancelPost(jobId: string): Promise<boolean> {
    const record = await this.postRepo.findById(jobId);
    if (!record || record.status === PostStatusEnum.PUBLISHED) {
      return false;
    }

    // Try to remove from queue
    const jobs = await this.postQueue.getJobs(['delayed', 'waiting']);
    for (const job of jobs) {
      if (job.data?.recordId === jobId) {
        await job.remove();
        break;
      }
    }

    await this.postRepo.updateStatus(record.id, PostStatusEnum.FAILED, 'Cancelled by user');
    return true;
  }

  private validateCommand(command: PostCommand): void {
    if (!command.topic || command.topic.trim().length === 0) {
      throw new Error('Topic is required and cannot be empty');
    }
    if (command.topic.length > TOPIC_MAX_LENGTH) {
      throw new Error(`Topic must not exceed ${TOPIC_MAX_LENGTH} characters`);
    }
    if (!['single', 'carousel', 'auto'].includes(command.postType)) {
      throw new Error('Post type must be "single", "carousel", or "auto"');
    }
    if (command.scheduleAt && command.scheduleAt <= new Date()) {
      throw new Error('Scheduled time must be in the future');
    }
  }
}
