import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectBot } from 'nestjs-telegraf';
import { Telegraf } from 'telegraf';
import { Context } from 'telegraf';
import { UserAccountRepository } from '../database/user-account.repository';
import { FacebookGraphService } from './facebook-graph.service';
import { TokenEncryptionService } from './token-encryption.service';

@Injectable()
export class TokenRefreshService {
  private readonly logger = new Logger(TokenRefreshService.name);

  constructor(
    private readonly userAccountRepo: UserAccountRepository,
    private readonly facebookGraph: FacebookGraphService,
    private readonly tokenEncryption: TokenEncryptionService,
    @InjectBot() private readonly bot: Telegraf<Context>,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async refreshExpiringTokens(): Promise<void> {
    this.logger.log('Starting daily token refresh check...');

    let accounts;
    try {
      accounts = await this.userAccountRepo.findTokensExpiringSoon(7);
    } catch (error) {
      this.logger.error(`Failed to query expiring tokens: ${error.message}`);
      return;
    }

    if (accounts.length === 0) {
      this.logger.log('No tokens expiring soon.');
      return;
    }

    this.logger.log(`Found ${accounts.length} token(s) expiring within 7 days.`);

    for (const account of accounts) {
      try {
        // Decrypt the current token
        const currentToken = this.tokenEncryption.decrypt(account.encryptedAccessToken);

        // Refresh via Facebook Graph API
        const newToken = await this.facebookGraph.refreshLongLivedToken(currentToken);

        // Encrypt the new token
        const encryptedNewToken = this.tokenEncryption.encrypt(newToken);

        // Update DB with new token and reset failure counter
        await this.userAccountRepo.upsert({
          telegramId: account.telegramId,
          encryptedAccessToken: encryptedNewToken,
          tokenIssuedAt: new Date(),
          consecutiveRefreshFailures: 0,
        });

        this.logger.log(`Successfully refreshed token for user ${account.telegramId}`);
      } catch (error) {
        const failures = (account.consecutiveRefreshFailures || 0) + 1;
        this.logger.error(
          `Failed to refresh token for user ${account.telegramId} (failure #${failures}): ${error.message}`,
        );

        // Increment consecutive failure counter
        await this.userAccountRepo.upsert({
          telegramId: account.telegramId,
          consecutiveRefreshFailures: failures,
        });

        // Notify user after 3 consecutive failures
        if (failures >= 3) {
          try {
            await this.bot.telegram.sendMessage(
              account.telegramId,
              '⚠️ Your Instagram connection needs attention!\n\n' +
                'We have been unable to refresh your access token for 3 consecutive days. ' +
                'Your Instagram connection may stop working soon.\n\n' +
                'Please use /connect to re-link your Instagram account.',
            );
            this.logger.warn(
              `Sent token refresh failure notification to user ${account.telegramId}`,
            );
          } catch (notifyError) {
            this.logger.error(
              `Failed to send notification to user ${account.telegramId}: ${notifyError.message}`,
            );
          }
        }
      }
    }

    this.logger.log('Daily token refresh check completed.');
  }
}
