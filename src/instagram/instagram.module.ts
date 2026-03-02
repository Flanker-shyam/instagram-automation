import { Module } from '@nestjs/common';
import { InstagramPublisherService } from './instagram-publisher.service';
import { DatabaseModule } from '../database/database.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [DatabaseModule, AuthModule],
  providers: [InstagramPublisherService],
  exports: [InstagramPublisherService],
})
export class InstagramModule {}
