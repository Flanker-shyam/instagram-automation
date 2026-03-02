import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostRecord } from '../common/entities/post-record.entity';
import { UserAccount } from '../common/entities/user-account.entity';
import { PostRecordRepository } from './post-record.repository';
import { UserAccountRepository } from './user-account.repository';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'sqlite',
      database: 'data/posts.db',
      entities: [PostRecord, UserAccount],
      synchronize: true,
    }),
    TypeOrmModule.forFeature([PostRecord, UserAccount]),
  ],
  providers: [PostRecordRepository, UserAccountRepository],
  exports: [PostRecordRepository, UserAccountRepository],
})
export class DatabaseModule {}
