import { Module } from '@nestjs/common';
import { TelegrafModule } from 'nestjs-telegraf';
import { ConfigService } from '@nestjs/config';
import { TelegramBotService } from './telegram-bot.service';
import { OrchestratorModule } from '../orchestrator/orchestrator.module';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';

@Module({
  imports: [
    TelegrafModule.forRootAsync({
      useFactory: (configService: ConfigService) => ({
        token: configService.get<string>('TELEGRAM_BOT_TOKEN', ''),
      }),
      inject: [ConfigService],
    }),
    OrchestratorModule,
    AuthModule,
    DatabaseModule,
  ],
  providers: [TelegramBotService],
  exports: [TelegramBotService],
})
export class TelegramModule {}
