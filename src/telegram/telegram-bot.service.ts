import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Ctx, Start, Command, Update } from 'nestjs-telegraf';
import { Context, Markup } from 'telegraf';
import { OrchestratorService } from '../orchestrator/orchestrator.service';
import { OAuthStateStore } from '../auth/oauth-state.store';
import { UserAccountRepository } from '../database/user-account.repository';
import { PostCommand } from '../common/types';
import { RATE_LIMIT } from '../common/constants';

@Update()
@Injectable()
export class TelegramBotService {
  private rateLimitMap = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly orchestrator: OrchestratorService,
    private readonly stateStore: OAuthStateStore,
    private readonly userAccountRepo: UserAccountRepository,
    private readonly configService: ConfigService,
  ) {}

  @Start()
  async onStart(@Ctx() ctx: Context) {
    await ctx.reply(
      '👋 Welcome to Instagram Post Automation!\n\n' +
      'Commands:\n' +
      '/post <topic> — Create and publish a post\n' +
      '/schedule <topic> --at <datetime> — Schedule a post\n' +
      '/status <jobId> — Check post status\n' +
      '/connect — Connect your Instagram account\n' +
      '/disconnect — Disconnect your Instagram account\n' +
      '/status_ig — Check Instagram connection status\n\n' +
      'Flags: --carousel, --style <style>, --slides <count>',
    );
  }

  @Command('connect')
  async onConnect(@Ctx() ctx: Context) {
    const chatId = ctx.chat?.id?.toString();
    if (!chatId) return;

    const existing = await this.userAccountRepo.findByTelegramId(chatId);
    const state = this.stateStore.generate(chatId);

    const appId = this.configService.get<string>('FACEBOOK_APP_ID', '');
    const callbackUrl = this.configService.get<string>('OAUTH_CALLBACK_URL', '');
    const oauthUrl =
      `https://www.facebook.com/v18.0/dialog/oauth` +
      `?client_id=${appId}` +
      `&redirect_uri=${encodeURIComponent(callbackUrl)}` +
      `&state=${state}` +
      `&scope=instagram_business_basic,instagram_business_content_publish,instagram_business_manage_messages`;

    if (existing) {
      await ctx.reply(
        '⚠️ You already have an Instagram account connected.\nClick below to reconnect with a new account.',
        Markup.inlineKeyboard([Markup.button.url('Reconnect Instagram', oauthUrl)]),
      );
    } else {
      await ctx.reply(
        '🔗 Connect your Instagram Business account:',
        Markup.inlineKeyboard([Markup.button.url('Connect Instagram', oauthUrl)]),
      );
    }
  }

  @Command('disconnect')
  async onDisconnect(@Ctx() ctx: Context) {
    const chatId = ctx.chat?.id?.toString();
    if (!chatId) return;

    const existing = await this.userAccountRepo.findByTelegramId(chatId);
    if (!existing) {
      await ctx.reply('ℹ️ No Instagram account is currently connected.');
      return;
    }

    await this.userAccountRepo.remove(chatId);
    await ctx.reply('✅ Your Instagram account has been disconnected.');
  }

  @Command('status_ig')
  async onStatusIg(@Ctx() ctx: Context) {
    const chatId = ctx.chat?.id?.toString();
    if (!chatId) return;

    const account = await this.userAccountRepo.findByTelegramId(chatId);
    if (!account) {
      await ctx.reply('ℹ️ No Instagram account connected. Use /connect to link your account.');
      return;
    }

    const tokenIssuedAt = new Date(account.tokenIssuedAt).getTime();
    const expiresAt = tokenIssuedAt + 60 * 24 * 60 * 60 * 1000; // 60 days
    const daysRemaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000)));

    await ctx.reply(
      `📊 Instagram Connection Status:\n` +
      `• Account ID: ${account.instagramBusinessAccountId}\n` +
      `• Token expires in: ${daysRemaining} day(s)`,
    );
  }

  @Command('post')
  async onPost(@Ctx() ctx: Context) {
    const chatId = ctx.chat?.id?.toString();
    if (!chatId) return;

    if (!this.checkRateLimit(chatId)) {
      const remaining = this.getRemainingCooldown(chatId);
      await ctx.reply(`⏳ Rate limit reached. Try again in ${remaining} minutes.`);
      return;
    }

    const text = (ctx.message as any)?.text || '';
    const command = this.parseCommand(chatId, text, '/post');
    if (!command) {
      await ctx.reply('❌ Usage: /post <topic> [--carousel] [--style <style>] [--slides <count>]');
      return;
    }

    try {
      const result = await this.orchestrator.createPost(command);
      await ctx.reply(`✅ Post queued! Job ID: ${result.jobId}\nUse /status ${result.jobId} to track progress.`);
    } catch (error) {
      await ctx.reply(`❌ Error: ${error.message}`);
    }
  }

  @Command('schedule')
  async onSchedule(@Ctx() ctx: Context) {
    const chatId = ctx.chat?.id?.toString();
    if (!chatId) return;

    if (!this.checkRateLimit(chatId)) {
      const remaining = this.getRemainingCooldown(chatId);
      await ctx.reply(`⏳ Rate limit reached. Try again in ${remaining} minutes.`);
      return;
    }

    const text = (ctx.message as any)?.text || '';
    const command = this.parseCommand(chatId, text, '/schedule');
    if (!command || !command.scheduleAt) {
      await ctx.reply('❌ Usage: /schedule <topic> --at <datetime>');
      return;
    }

    try {
      const result = await this.orchestrator.createPost(command);
      await ctx.reply(`📅 Post scheduled for ${command.scheduleAt.toISOString()}!\nJob ID: ${result.jobId}`);
    } catch (error) {
      await ctx.reply(`❌ Error: ${error.message}`);
    }
  }

  @Command('status')
  async onStatus(@Ctx() ctx: Context) {
    const text = (ctx.message as any)?.text || '';
    const parts = text.split(/\s+/);
    const jobId = parts[1];

    if (!jobId) {
      await ctx.reply('❌ Usage: /status <jobId>');
      return;
    }

    const status = await this.orchestrator.getPostStatus(jobId);
    const emoji = {
      queued: '⏳',
      generating_text: '✍️',
      generating_images: '🎨',
      optimizing: '⚡',
      publishing: '📤',
      done: '✅',
      failed: '❌',
    }[status.stage] || '❓';

    let message = `${emoji} Status: ${status.stage} (${status.progress}%)`;
    if (status.result?.permalink) {
      message += `\n🔗 ${status.result.permalink}`;
    }
    await ctx.reply(message);
  }

  parseCommand(chatId: string, text: string, commandPrefix: string): PostCommand | null {
    // Remove command prefix
    let remaining = text.replace(commandPrefix, '').trim();
    if (!remaining) return null;

    // Sanitize input
    remaining = this.sanitize(remaining);

    // Extract flags
    const flags = this.extractFlags(remaining);
    const topic = remaining
      .replace(/--\w+\s+\S+/g, '')
      .replace(/--\w+/g, '')
      .replace(/"/g, '')
      .trim();

    if (!topic) return null;

    const command: PostCommand = {
      chatId,
      topic,
      postType: flags.carousel ? 'carousel' : 'auto',
    };

    if (flags.style) command.style = flags.style;
    if (flags.slides) command.slideCount = parseInt(flags.slides, 10);
    if (flags.at) {
      const date = new Date(flags.at);
      if (!isNaN(date.getTime())) command.scheduleAt = date;
    }

    return command;
  }

  private extractFlags(text: string): Record<string, string> {
    const flags: Record<string, string> = {};
    const flagRegex = /--(\w+)(?:\s+(\S+))?/g;
    let match: RegExpExecArray | null;

    while ((match = flagRegex.exec(text)) !== null) {
      flags[match[1]] = match[2] || 'true';
    }
    return flags;
  }

  private sanitize(input: string): string {
    // Strip potential prompt injection patterns
    return input
      .replace(/\{[^}]*\}/g, '')       // Remove JSON-like injections
      .replace(/```[\s\S]*?```/g, '')   // Remove code blocks
      .replace(/<[^>]*>/g, '')          // Remove HTML tags
      .trim();
  }

  private checkRateLimit(chatId: string): boolean {
    const now = Date.now();
    const entry = this.rateLimitMap.get(chatId);

    if (!entry || now > entry.resetAt) {
      this.rateLimitMap.set(chatId, {
        count: 1,
        resetAt: now + RATE_LIMIT.WINDOW_MS,
      });
      return true;
    }

    if (entry.count >= RATE_LIMIT.MAX_REQUESTS_PER_HOUR) {
      return false;
    }

    entry.count++;
    return true;
  }

  private getRemainingCooldown(chatId: string): number {
    const entry = this.rateLimitMap.get(chatId);
    if (!entry) return 0;
    return Math.ceil((entry.resetAt - Date.now()) / 60000);
  }

  async sendReply(chatId: string, text: string): Promise<void> {
    // This would use the Telegraf bot instance directly
    // Implemented via the @Ctx() pattern in command handlers
  }
}
