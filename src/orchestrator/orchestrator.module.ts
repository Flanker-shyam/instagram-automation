import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { ConfigService } from '@nestjs/config';
import { OrchestratorService } from './orchestrator.service';
import { PostGenerationProcessor } from './post-generation.processor';
import { ContentStrategyModule } from '../content-strategy/content-strategy.module';
import { OptimizationModule } from '../optimization/optimization.module';
import { InstagramModule } from '../instagram/instagram.module';
import { DatabaseModule } from '../database/database.module';
import { QUEUE_CONFIG } from '../common/constants';

@Module({
  imports: [
    BullModule.forRootAsync({
      useFactory: (configService: ConfigService) => ({
        redis: configService.get<string>('REDIS_URL', 'redis://localhost:6379'),
      }),
      inject: [ConfigService],
    }),
    BullModule.registerQueue({
      name: QUEUE_CONFIG.POST_GENERATION_QUEUE,
    }),
    ContentStrategyModule,
    OptimizationModule,
    InstagramModule,
    DatabaseModule,
  ],
  providers: [OrchestratorService, PostGenerationProcessor],
  exports: [OrchestratorService],
})
export class OrchestratorModule {}
