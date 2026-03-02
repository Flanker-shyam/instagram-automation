import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppConfigModule } from './config/app-config.module';
import { DatabaseModule } from './database/database.module';
import { ProvidersModule } from './providers/providers.module';
import { ContentStrategyModule } from './content-strategy/content-strategy.module';
import { OptimizationModule } from './optimization/optimization.module';
import { InstagramModule } from './instagram/instagram.module';
import { OrchestratorModule } from './orchestrator/orchestrator.module';
import { TelegramModule } from './telegram/telegram.module';
import { AuthModule } from './auth/auth.module';

@Module({
  imports: [
    AppConfigModule,
    ScheduleModule.forRoot(),
    DatabaseModule,
    ProvidersModule,
    ContentStrategyModule,
    OptimizationModule,
    InstagramModule,
    OrchestratorModule,
    TelegramModule,
    AuthModule,
  ],
})
export class AppModule {}
