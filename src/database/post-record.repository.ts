import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PostRecord } from '../common/entities/post-record.entity';
import { PostStatusEnum, STATUS_TRANSITIONS } from '../common/constants';

@Injectable()
export class PostRecordRepository {
  constructor(
    @InjectRepository(PostRecord)
    private readonly repo: Repository<PostRecord>,
  ) {}

  async create(data: Partial<PostRecord>): Promise<PostRecord> {
    const record = this.repo.create({
      ...data,
      status: PostStatusEnum.QUEUED,
    });
    return this.repo.save(record);
  }

  async findById(id: string): Promise<PostRecord | null> {
    return this.repo.findOne({ where: { id } });
  }

  async updateStatus(
    id: string,
    newStatus: PostStatusEnum,
    error?: string,
  ): Promise<PostRecord> {
    const record = await this.repo.findOneOrFail({ where: { id } });
    const allowed = STATUS_TRANSITIONS[record.status] || [];

    if (!allowed.includes(newStatus)) {
      throw new Error(
        `Invalid status transition: ${record.status} → ${newStatus}`,
      );
    }

    record.status = newStatus;
    if (error) record.error = error;
    if (newStatus === PostStatusEnum.PUBLISHED) {
      record.publishedAt = new Date();
    }
    return this.repo.save(record);
  }

  async updateResult(
    id: string,
    result: { instagramPostId?: string; permalink?: string; caption?: string; hashtags?: string[]; imageUrls?: string[] },
  ): Promise<PostRecord> {
    const record = await this.repo.findOneOrFail({ where: { id } });
    Object.assign(record, result);
    return this.repo.save(record);
  }
}
