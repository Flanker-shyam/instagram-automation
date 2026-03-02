import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, Repository } from 'typeorm';
import { UserAccount } from '../common/entities/user-account.entity';

@Injectable()
export class UserAccountRepository {
  constructor(
    @InjectRepository(UserAccount)
    private readonly repo: Repository<UserAccount>,
  ) {}

  async findByTelegramId(telegramId: string): Promise<UserAccount | null> {
    return this.repo.findOne({ where: { telegramId } });
  }

  async upsert(data: Partial<UserAccount>): Promise<UserAccount> {
    if (data.telegramId) {
      const existing = await this.repo.findOne({
        where: { telegramId: data.telegramId },
      });
      if (existing) {
        Object.assign(existing, data);
        return this.repo.save(existing);
      }
    }
    const record = this.repo.create(data);
    return this.repo.save(record);
  }

  async remove(telegramId: string): Promise<boolean> {
    const result = await this.repo.delete({ telegramId });
    return (result.affected ?? 0) > 0;
  }

  async findTokensExpiringSoon(withinDays: number): Promise<UserAccount[]> {
    // Token expires at tokenIssuedAt + 60 days.
    // We need: tokenIssuedAt + 60 days - now <= withinDays
    // Rearranged: tokenIssuedAt <= now - (60 - withinDays) days
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - (60 - withinDays));

    return this.repo.find({
      where: {
        tokenIssuedAt: LessThanOrEqual(cutoffDate),
      },
    });
  }
}
