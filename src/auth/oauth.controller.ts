import { Controller, Get, Query, Res, Logger, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { InjectBot } from 'nestjs-telegraf';
import { Telegraf } from 'telegraf';
import { Context } from 'telegraf';
import { OAuthStateStore } from './oauth-state.store';
import { FacebookGraphService } from './facebook-graph.service';
import { TokenEncryptionService } from './token-encryption.service';
import { UserAccountRepository } from '../database/user-account.repository';
import { OAuthEnabledGuard } from './oauth-enabled.guard';

@Controller('auth/instagram')
@UseGuards(OAuthEnabledGuard)
export class OAuthController {
  private readonly logger = new Logger(OAuthController.name);

  constructor(
    private readonly stateStore: OAuthStateStore,
    private readonly facebookGraph: FacebookGraphService,
    private readonly tokenEncryption: TokenEncryptionService,
    private readonly userAccountRepo: UserAccountRepository,
    @InjectBot() private readonly bot: Telegraf<Context>,
  ) {}

  @Get('callback')
  async handleCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Res() res: Response,
  ): Promise<void> {
    // 1. Validate state parameter
    const chatId = this.stateStore.validate(state);
    if (!chatId) {
      this.logger.warn(`Invalid or expired OAuth state: ${state}`);
      res.status(400).send(this.renderErrorHtml(
        'Invalid or Expired State',
        'The authorization link has expired or is invalid. Please go back to Telegram and use /connect to try again.',
      ));
      return;
    }

    try {
      // 2. Exchange code for short-lived token
      const shortToken = await this.facebookGraph.exchangeCodeForToken(code);

      // 3. Exchange short-lived for long-lived token
      const longToken = await this.facebookGraph.exchangeLongLivedToken(shortToken);

      // 4. Discover Instagram Business Account
      let igAccount: { igAccountId: string; pageId: string };
      try {
        igAccount = await this.facebookGraph.discoverInstagramAccount(longToken);
      } catch (discoveryError) {
        const message = discoveryError?.message || 'Unknown error';
        if (
          message.includes('No Instagram Business Account') ||
          message.includes('No Facebook Pages found')
        ) {
          this.logger.warn(`No IG Business Account for chat ${chatId}: ${message}`);
          res.status(400).send(this.renderErrorHtml(
            'No Instagram Business Account Found',
            'We could not find an Instagram Business Account linked to your Facebook Pages. ' +
            'To set one up:<br><br>' +
            '1. Go to your Facebook Page settings<br>' +
            '2. Click "Professional dashboard" or "Instagram"<br>' +
            '3. Connect your Instagram Business or Creator account<br><br>' +
            'Once connected, return to Telegram and use /connect again.',
          ));
          return;
        }
        throw discoveryError;
      }

      // 5. Encrypt the long-lived token
      const encryptedToken = this.tokenEncryption.encrypt(longToken);

      // 6. Upsert user account
      await this.userAccountRepo.upsert({
        telegramId: chatId,
        encryptedAccessToken: encryptedToken,
        instagramBusinessAccountId: igAccount.igAccountId,
        facebookPageId: igAccount.pageId,
        tokenIssuedAt: new Date(),
      });

      // 7. Send Telegram confirmation message
      try {
        await this.bot.telegram.sendMessage(
          chatId,
          '✅ Instagram connected successfully! You can now use /post to publish content to your Instagram account.',
        );
      } catch (telegramError) {
        this.logger.warn(`Failed to send Telegram confirmation to ${chatId}: ${telegramError.message}`);
      }

      // 8. Return success HTML
      res.status(200).send(this.renderSuccessHtml());
    } catch (error) {
      this.logger.error(`OAuth callback failed for chat ${chatId}: ${error.message}`);
      res.status(400).send(this.renderErrorHtml(
        'Connection Failed',
        `Something went wrong while connecting your Instagram account: ${error.message}. ` +
        'Please return to Telegram and try /connect again.',
      ));
    }
  }

  private renderSuccessHtml(): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Instagram Connected</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; justify-content: center; align-items: center; min-height: 100vh; margin: 0; background: #f0f2f5; }
    .card { background: white; border-radius: 12px; padding: 40px; text-align: center; max-width: 400px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    .icon { font-size: 48px; margin-bottom: 16px; }
    h1 { color: #1a1a1a; font-size: 24px; margin-bottom: 8px; }
    p { color: #65676b; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✅</div>
    <h1>Instagram Connected!</h1>
    <p>Your Instagram account has been successfully linked. You can close this window and return to Telegram.</p>
  </div>
</body>
</html>`;
  }

  private renderErrorHtml(title: string, message: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; justify-content: center; align-items: center; min-height: 100vh; margin: 0; background: #f0f2f5; }
    .card { background: white; border-radius: 12px; padding: 40px; text-align: center; max-width: 400px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    .icon { font-size: 48px; margin-bottom: 16px; }
    h1 { color: #e74c3c; font-size: 24px; margin-bottom: 8px; }
    p { color: #65676b; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">❌</div>
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`;
  }
}
