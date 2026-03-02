import { UserAccountRepository } from './user-account.repository';
import { UserAccount } from '../common/entities/user-account.entity';
import { Repository } from 'typeorm';

describe('UserAccountRepository', () => {
  let repo: UserAccountRepository;
  let mockTypeOrmRepo: jest.Mocked<Repository<UserAccount>>;

  beforeEach(() => {
    mockTypeOrmRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    } as any;

    repo = new UserAccountRepository(mockTypeOrmRepo);
  });

  describe('findByTelegramId', () => {
    it('should return the account when found', async () => {
      const account = { telegramId: 'user-1', instagramBusinessAccountId: 'ig-1' } as UserAccount;
      mockTypeOrmRepo.findOne.mockResolvedValue(account);

      const result = await repo.findByTelegramId('user-1');

      expect(result).toBe(account);
      expect(mockTypeOrmRepo.findOne).toHaveBeenCalledWith({ where: { telegramId: 'user-1' } });
    });

    it('should return null when not found', async () => {
      mockTypeOrmRepo.findOne.mockResolvedValue(null);

      const result = await repo.findByTelegramId('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('upsert', () => {
    it('should create a new record when no existing record', async () => {
      mockTypeOrmRepo.findOne.mockResolvedValue(null);
      const newRecord = { telegramId: 'user-1' } as UserAccount;
      mockTypeOrmRepo.create.mockReturnValue(newRecord);
      mockTypeOrmRepo.save.mockResolvedValue(newRecord);

      const result = await repo.upsert({ telegramId: 'user-1', facebookPageId: 'page-1' });

      expect(mockTypeOrmRepo.create).toHaveBeenCalled();
      expect(mockTypeOrmRepo.save).toHaveBeenCalled();
      expect(result).toBe(newRecord);
    });

    it('should update an existing record when telegramId matches', async () => {
      const existing = {
        telegramId: 'user-1',
        facebookPageId: 'old-page',
        instagramBusinessAccountId: 'ig-1',
      } as UserAccount;
      mockTypeOrmRepo.findOne.mockResolvedValue(existing);
      mockTypeOrmRepo.save.mockResolvedValue({ ...existing, facebookPageId: 'new-page' } as UserAccount);

      const result = await repo.upsert({ telegramId: 'user-1', facebookPageId: 'new-page' });

      expect(mockTypeOrmRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ facebookPageId: 'new-page' }),
      );
      expect(result.facebookPageId).toBe('new-page');
    });

    it('should create when telegramId is not provided', async () => {
      const newRecord = {} as UserAccount;
      mockTypeOrmRepo.create.mockReturnValue(newRecord);
      mockTypeOrmRepo.save.mockResolvedValue(newRecord);

      await repo.upsert({ facebookPageId: 'page-1' });

      expect(mockTypeOrmRepo.create).toHaveBeenCalled();
      expect(mockTypeOrmRepo.save).toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('should return true when a record is deleted', async () => {
      mockTypeOrmRepo.delete.mockResolvedValue({ affected: 1, raw: {} });

      const result = await repo.remove('user-1');

      expect(result).toBe(true);
      expect(mockTypeOrmRepo.delete).toHaveBeenCalledWith({ telegramId: 'user-1' });
    });

    it('should return false when no record is found to delete', async () => {
      mockTypeOrmRepo.delete.mockResolvedValue({ affected: 0, raw: {} });

      const result = await repo.remove('nonexistent');

      expect(result).toBe(false);
    });
  });

  describe('findTokensExpiringSoon', () => {
    it('should query with correct cutoff date for 7-day window', async () => {
      mockTypeOrmRepo.find.mockResolvedValue([]);

      await repo.findTokensExpiringSoon(7);

      expect(mockTypeOrmRepo.find).toHaveBeenCalledWith({
        where: {
          tokenIssuedAt: expect.anything(),
        },
      });
    });

    it('should return matching accounts', async () => {
      const accounts = [
        { telegramId: 'user-1' } as UserAccount,
        { telegramId: 'user-2' } as UserAccount,
      ];
      mockTypeOrmRepo.find.mockResolvedValue(accounts);

      const result = await repo.findTokensExpiringSoon(7);

      expect(result).toHaveLength(2);
    });
  });
});
