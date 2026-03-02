import { PostRecordRepository } from './post-record.repository';
import { PostRecord } from '../common/entities/post-record.entity';
import { PostStatusEnum } from '../common/constants';
import { Repository } from 'typeorm';

/**
 * Validates: Requirements 7.7, 12.1
 */

type MockRepository = Partial<Record<keyof Repository<PostRecord>, jest.Mock>>;

function createMockRepo(): MockRepository {
  return {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    findOneOrFail: jest.fn(),
  };
}

function makeRecord(overrides: Partial<PostRecord> = {}): PostRecord {
  return {
    id: 'test-uuid-1',
    chatId: '12345',
    topic: 'AI trends',
    postType: 'single',
    status: PostStatusEnum.QUEUED,
    caption: '',
    hashtags: [],
    imageUrls: [],
    instagramPostId: null,
    permalink: null,
    scheduledAt: null,
    publishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    error: null,
    metadata: null,
    ...overrides,
  };
}

describe('PostRecordRepository', () => {
  let repository: PostRecordRepository;
  let mockRepo: MockRepository;

  beforeEach(() => {
    mockRepo = createMockRepo();
    repository = new PostRecordRepository(mockRepo as unknown as Repository<PostRecord>);
  });

  describe('create()', () => {
    it('should create a record with status QUEUED and return it with an ID', async () => {
      const input: Partial<PostRecord> = {
        chatId: '12345',
        topic: 'AI trends',
        postType: 'single',
      };
      const created = makeRecord(input);

      mockRepo.create!.mockReturnValue(created);
      mockRepo.save!.mockResolvedValue(created);

      const result = await repository.create(input);

      expect(mockRepo.create).toHaveBeenCalledWith({
        ...input,
        status: PostStatusEnum.QUEUED,
      });
      expect(mockRepo.save).toHaveBeenCalledWith(created);
      expect(result).toBe(created);
      expect(result.id).toBeDefined();
      expect(result.status).toBe(PostStatusEnum.QUEUED);
    });

    it('should override any provided status with QUEUED', async () => {
      const input: Partial<PostRecord> = {
        chatId: '99',
        topic: 'test',
        postType: 'carousel',
        status: PostStatusEnum.PUBLISHED,
      };
      const created = makeRecord({ ...input, status: PostStatusEnum.QUEUED });

      mockRepo.create!.mockReturnValue(created);
      mockRepo.save!.mockResolvedValue(created);

      await repository.create(input);

      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ status: PostStatusEnum.QUEUED }),
      );
    });
  });

  describe('findById()', () => {
    it('should return a record when found', async () => {
      const record = makeRecord();
      mockRepo.findOne!.mockResolvedValue(record);

      const result = await repository.findById('test-uuid-1');

      expect(mockRepo.findOne).toHaveBeenCalledWith({ where: { id: 'test-uuid-1' } });
      expect(result).toBe(record);
    });

    it('should return null when record does not exist', async () => {
      mockRepo.findOne!.mockResolvedValue(null);

      const result = await repository.findById('nonexistent-id');

      expect(result).toBeNull();
    });
  });

  describe('updateStatus()', () => {
    it('should transition from QUEUED to GENERATING', async () => {
      const record = makeRecord({ status: PostStatusEnum.QUEUED });
      const saved = makeRecord({ status: PostStatusEnum.GENERATING });

      mockRepo.findOneOrFail!.mockResolvedValue(record);
      mockRepo.save!.mockResolvedValue(saved);

      const result = await repository.updateStatus('test-uuid-1', PostStatusEnum.GENERATING);

      expect(record.status).toBe(PostStatusEnum.GENERATING);
      expect(mockRepo.save).toHaveBeenCalledWith(record);
      expect(result).toBe(saved);
    });

    it('should transition from QUEUED to FAILED', async () => {
      const record = makeRecord({ status: PostStatusEnum.QUEUED });
      mockRepo.findOneOrFail!.mockResolvedValue(record);
      mockRepo.save!.mockResolvedValue(record);

      await repository.updateStatus('test-uuid-1', PostStatusEnum.FAILED, 'some error');

      expect(record.status).toBe(PostStatusEnum.FAILED);
      expect(record.error).toBe('some error');
    });

    it('should set publishedAt when transitioning to PUBLISHED', async () => {
      const record = makeRecord({ status: PostStatusEnum.PUBLISHING });
      mockRepo.findOneOrFail!.mockResolvedValue(record);
      mockRepo.save!.mockResolvedValue(record);

      await repository.updateStatus('test-uuid-1', PostStatusEnum.PUBLISHED);

      expect(record.status).toBe(PostStatusEnum.PUBLISHED);
      expect(record.publishedAt).toBeInstanceOf(Date);
    });

    it('should throw on invalid backward transition (GENERATING → QUEUED)', async () => {
      const record = makeRecord({ status: PostStatusEnum.GENERATING });
      mockRepo.findOneOrFail!.mockResolvedValue(record);

      await expect(
        repository.updateStatus('test-uuid-1', PostStatusEnum.QUEUED),
      ).rejects.toThrow('Invalid status transition: generating → queued');
    });

    it('should throw on invalid transition from terminal state (PUBLISHED)', async () => {
      const record = makeRecord({ status: PostStatusEnum.PUBLISHED });
      mockRepo.findOneOrFail!.mockResolvedValue(record);

      await expect(
        repository.updateStatus('test-uuid-1', PostStatusEnum.GENERATING),
      ).rejects.toThrow('Invalid status transition: published → generating');
    });

    it('should throw on invalid transition from terminal state (FAILED)', async () => {
      const record = makeRecord({ status: PostStatusEnum.FAILED });
      mockRepo.findOneOrFail!.mockResolvedValue(record);

      await expect(
        repository.updateStatus('test-uuid-1', PostStatusEnum.QUEUED),
      ).rejects.toThrow('Invalid status transition: failed → queued');
    });

    it('should propagate findOneOrFail error for non-existent record', async () => {
      mockRepo.findOneOrFail!.mockRejectedValue(new Error('Entity not found'));

      await expect(
        repository.updateStatus('nonexistent', PostStatusEnum.GENERATING),
      ).rejects.toThrow('Entity not found');
    });
  });

  describe('updateResult()', () => {
    it('should update instagramPostId and permalink', async () => {
      const record = makeRecord();
      mockRepo.findOneOrFail!.mockResolvedValue(record);
      mockRepo.save!.mockResolvedValue(record);

      await repository.updateResult('test-uuid-1', {
        instagramPostId: 'ig-123',
        permalink: 'https://instagram.com/p/abc',
      });

      expect(record.instagramPostId).toBe('ig-123');
      expect(record.permalink).toBe('https://instagram.com/p/abc');
      expect(mockRepo.save).toHaveBeenCalledWith(record);
    });

    it('should update caption and hashtags', async () => {
      const record = makeRecord();
      mockRepo.findOneOrFail!.mockResolvedValue(record);
      mockRepo.save!.mockResolvedValue(record);

      await repository.updateResult('test-uuid-1', {
        caption: 'New caption',
        hashtags: ['#ai', '#tech'],
      });

      expect(record.caption).toBe('New caption');
      expect(record.hashtags).toEqual(['#ai', '#tech']);
    });

    it('should update imageUrls', async () => {
      const record = makeRecord();
      mockRepo.findOneOrFail!.mockResolvedValue(record);
      mockRepo.save!.mockResolvedValue(record);

      await repository.updateResult('test-uuid-1', {
        imageUrls: ['https://img.host/1.jpg', 'https://img.host/2.jpg'],
      });

      expect(record.imageUrls).toEqual(['https://img.host/1.jpg', 'https://img.host/2.jpg']);
    });

    it('should propagate findOneOrFail error for non-existent record', async () => {
      mockRepo.findOneOrFail!.mockRejectedValue(new Error('Entity not found'));

      await expect(
        repository.updateResult('nonexistent', { permalink: 'https://example.com' }),
      ).rejects.toThrow('Entity not found');
    });
  });
});
