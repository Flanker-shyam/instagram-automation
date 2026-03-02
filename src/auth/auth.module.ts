import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { OAuthController } from './oauth.controller';
import { OAuthStateStore } from './oauth-state.store';
import { FacebookGraphService } from './facebook-graph.service';
import { TokenEncryptionService } from './token-encryption.service';
import { TokenRefreshService } from './token-refresh.service';
import { OAuthEnabledGuard } from './oauth-enabled.guard';

@Module({
  imports: [DatabaseModule],
  controllers: [OAuthController],
  providers: [
    OAuthStateStore,
    FacebookGraphService,
    TokenEncryptionService,
    TokenRefreshService,
    OAuthEnabledGuard,
  ],
  exports: [OAuthStateStore, TokenEncryptionService],
})
export class AuthModule {}
