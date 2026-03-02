import { Module } from '@nestjs/common';
import { ContentStrategyService } from './content-strategy.service';
import { ProvidersModule } from '../providers/providers.module';

@Module({
  imports: [ProvidersModule],
  providers: [ContentStrategyService],
  exports: [ContentStrategyService],
})
export class ContentStrategyModule {}
