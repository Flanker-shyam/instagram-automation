import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { createHmac } from 'crypto';
import { OptimizedContent, ImageResult } from '../common/types';
import { PublishResult, MediaStatus } from '../common/types/publish';
import { UserAccountRepository } from '../database/user-account.repository';
import { TokenEncryptionService } from '../auth/token-encryption.service';

/** Instagram long-lived tokens last 60 days */
const TOKEN_LIFETIME_MS = 60 * 24 * 60 * 60 * 1000;
/** Refresh when 7 days or fewer remain */
const REFRESH_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;
/** Check once per day */
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** Signed URL expiration: 1 hour (enough for Instagram to fetch the image) */
const SIGNED_URL_EXPIRATION_MS = 60 * 60 * 1000;

@Injectable()
export class InstagramPublisherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InstagramPublisherService.name);
  private accessToken: string;
  private accountId: string;
  private graphApiBase = 'https://graph.facebook.com/v18.0';

  /** Timestamp when the current token was issued or last refreshed */
  private tokenIssuedAt: Date;
  /** Handle for the periodic refresh check interval */
  private refreshCheckInterval: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly userAccountRepo: UserAccountRepository,
    private readonly tokenEncryption: TokenEncryptionService,
  ) {
    this.accessToken = this.configService.get<string>('INSTAGRAM_ACCESS_TOKEN', '');
    this.accountId = this.configService.get<string>('INSTAGRAM_BUSINESS_ACCOUNT_ID', '');
    this.tokenIssuedAt = new Date();
  }

  onModuleInit(): void {
    this.startTokenRefreshSchedule();
  }

  onModuleDestroy(): void {
    this.stopTokenRefreshSchedule();
  }

  /**
   * Start a daily interval that checks whether the token needs refreshing.
   * Exposed for testing — callers should not need to invoke this directly.
   */
  startTokenRefreshSchedule(): void {
    this.stopTokenRefreshSchedule();
    this.refreshCheckInterval = setInterval(
      () => this.checkAndRefreshToken(),
      CHECK_INTERVAL_MS,
    );
    // Unref so the interval doesn't prevent Node from exiting gracefully
    if (this.refreshCheckInterval && typeof this.refreshCheckInterval === 'object' && 'unref' in this.refreshCheckInterval) {
      (this.refreshCheckInterval as NodeJS.Timeout).unref();
    }
    this.logger.log('Token auto-refresh schedule started (daily check)');
  }

  /**
   * Stop the periodic refresh check.
   */
  stopTokenRefreshSchedule(): void {
    if (this.refreshCheckInterval) {
      clearInterval(this.refreshCheckInterval);
      this.refreshCheckInterval = null;
    }
  }

  /**
   * Returns true if the token should be refreshed (≤ 7 days remaining).
   */
  shouldRefreshToken(now: Date = new Date()): boolean {
    const elapsed = now.getTime() - this.tokenIssuedAt.getTime();
    const remaining = TOKEN_LIFETIME_MS - elapsed;
    return remaining <= REFRESH_THRESHOLD_MS;
  }

  /**
   * Check token expiry and refresh if within the 7-day threshold.
   */
  async checkAndRefreshToken(): Promise<boolean> {
    if (!this.shouldRefreshToken()) {
      this.logger.debug('Token still valid, no refresh needed');
      return false;
    }

    this.logger.log('Token approaching expiry, refreshing...');
    try {
      await this.refreshAccessToken();
      this.logger.log('Token refreshed successfully');
      return true;
    } catch (error) {
      this.logger.error(`Token auto-refresh failed: ${error.message}`);
      return false;
    }
  }

  /** Expose tokenIssuedAt for testing */
  getTokenIssuedAt(): Date {
    return this.tokenIssuedAt;
  }

  /** Allow setting tokenIssuedAt for testing */
  setTokenIssuedAt(date: Date): void {
    this.tokenIssuedAt = date;
  }

  /**
   * Resolve per-user credentials from the database.
   * Looks up the UserAccount by chatId, decrypts the token, and returns credentials.
   * Throws if no account is found.
   */
  private async resolveCredentials(chatId: string): Promise<{ accessToken: string; accountId: string }> {
    const account = await this.userAccountRepo.findByTelegramId(chatId);
    if (!account) {
      throw new Error('No Instagram account connected. Use /connect to link your account.');
    }
    const accessToken = this.tokenEncryption.decrypt(account.encryptedAccessToken);
    return { accessToken, accountId: account.instagramBusinessAccountId };
  }

  async publishSingle(content: OptimizedContent, chatId?: string): Promise<PublishResult> {
    try {
      let token = this.accessToken;
      let account = this.accountId;

      if (chatId) {
        const creds = await this.resolveCredentials(chatId);
        token = creds.accessToken;
        account = creds.accountId;
      }

      const imageUrl = await this.uploadImage(content.images[0]);
      const caption = `${content.caption}\n\n${content.hashtags.join(' ')}`;

      // Create media container
      const containerId = await this.createMediaContainer({
        image_url: imageUrl,
        caption,
      }, token, account);

      await this.waitForMediaReady(containerId, token);

      // Publish
      return await this.publishMedia(containerId, token, account);
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  async publishCarousel(content: OptimizedContent, chatId?: string): Promise<PublishResult> {
    const childContainerIds: string[] = [];

    try {
      let token = this.accessToken;
      let account = this.accountId;

      if (chatId) {
        const creds = await this.resolveCredentials(chatId);
        token = creds.accessToken;
        account = creds.accountId;
      }

      // Create child containers
      for (const image of content.images) {
        const imageUrl = await this.uploadImage(image);
        const containerId = await this.createMediaContainer({
          image_url: imageUrl,
          is_carousel_item: true,
        }, token, account);
        await this.waitForMediaReady(containerId, token);
        childContainerIds.push(containerId);
      }

      // Create carousel container
      const caption = `${content.caption}\n\n${content.hashtags.join(' ')}`;
      const carouselId = await this.createMediaContainer({
        media_type: 'CAROUSEL',
        caption,
        children: childContainerIds,
      }, token, account);

      await this.waitForMediaReady(carouselId, token);
      return await this.publishMedia(carouselId, token, account);
    } catch (error) {
      // Cleanup orphaned containers
      const token = this.accessToken;
      for (const id of childContainerIds) {
        await this.deleteMediaContainer(id, token).catch(() => {});
      }
      return { success: false, error: error.message };
    }
  }

  async checkMediaStatus(containerId: string, token?: string): Promise<MediaStatus> {
    const accessToken = token || this.accessToken;
    const response = await axios.get(
      `${this.graphApiBase}/${containerId}`,
      { params: { fields: 'status_code', access_token: accessToken } },
    );
    return response.data.status_code as MediaStatus;
  }

  async uploadImage(image: ImageResult): Promise<string> {
    // In production, upload to S3/GCS/Cloudinary and return public URL
    // For now, use a placeholder that would be replaced with actual hosting
    const baseUrl = this.configService.get<string>('IMAGE_HOSTING_BASE_URL', 'https://images.example.com');
    const filename = `ig-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
    // TODO: Implement actual image upload to hosting service

    // Generate signed URL with expiration for security (Requirement 12.7)
    const expires = Date.now() + SIGNED_URL_EXPIRATION_MS;
    const signature = this.generateSignature(filename, expires);
    return `${baseUrl}/${filename}?expires=${expires}&signature=${signature}`;
  }

  /**
   * Generate an HMAC-SHA256 signature for a filename + expiration pair.
   */
  generateSignature(filename: string, expires: number): string {
    const secret = this.configService.get<string>('IMAGE_SIGNING_SECRET');
    if (!secret) {
      throw new Error('IMAGE_SIGNING_SECRET environment variable is required');
    }
    return createHmac('sha256', secret)
      .update(`${filename}:${expires}`)
      .digest('hex');
  }

  /**
   * Verify a signed URL is valid and not expired.
   * Returns true if the signature matches and the URL has not expired.
   */
  verifySignedUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      const filename = parsed.pathname.split('/').pop() || '';
      const expires = parseInt(parsed.searchParams.get('expires') || '0', 10);
      const signature = parsed.searchParams.get('signature') || '';

      if (!filename || !expires || !signature) return false;
      if (Date.now() > expires) return false;

      const expectedSignature = this.generateSignature(filename, expires);
      return signature === expectedSignature;
    } catch {
      return false;
    }
  }

  async refreshAccessToken(): Promise<string> {
    try {
      const response = await axios.get(
        `${this.graphApiBase}/oauth/access_token`,
        {
          params: {
            grant_type: 'fb_exchange_token',
            client_id: this.configService.get<string>('FACEBOOK_APP_ID'),
            client_secret: this.configService.get<string>('FACEBOOK_APP_SECRET'),
            fb_exchange_token: this.accessToken,
          },
        },
      );
      this.accessToken = response.data.access_token;
      this.tokenIssuedAt = new Date();
      return this.accessToken;
    } catch (error) {
      throw new Error(`Failed to refresh Instagram access token: ${error.message}`);
    }
  }

  private async createMediaContainer(params: Record<string, any>, token?: string, account?: string): Promise<string> {
    const accessToken = token || this.accessToken;
    const accountId = account || this.accountId;
    const response = await axios.post(
      `${this.graphApiBase}/${accountId}/media`,
      null,
      { params: { ...params, access_token: accessToken } },
    );
    return response.data.id;
  }

  private async waitForMediaReady(containerId: string, token?: string, maxWaitMs = 60000): Promise<void> {
    const startTime = Date.now();
    let delay = 2000;

    while (Date.now() - startTime < maxWaitMs) {
      const status = await this.checkMediaStatus(containerId, token);
      if (status === 'FINISHED') return;
      if (status === 'ERROR') throw new Error(`Media container ${containerId} failed`);

      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 30000); // exponential backoff, max 30s
    }

    throw new Error(`Media container ${containerId} timed out`);
  }

  private async publishMedia(containerId: string, token?: string, account?: string): Promise<PublishResult> {
    const accessToken = token || this.accessToken;
    const accountId = account || this.accountId;
    const response = await axios.post(
      `${this.graphApiBase}/${accountId}/media_publish`,
      null,
      { params: { creation_id: containerId, access_token: accessToken } },
    );

    const postId = response.data.id;
    // Fetch permalink
    const postInfo = await axios.get(
      `${this.graphApiBase}/${postId}`,
      { params: { fields: 'permalink', access_token: accessToken } },
    );

    return {
      success: true,
      postId,
      permalink: postInfo.data.permalink,
    };
  }

  private async deleteMediaContainer(containerId: string, token?: string): Promise<void> {
    const accessToken = token || this.accessToken;
    await axios.delete(
      `${this.graphApiBase}/${containerId}`,
      { params: { access_token: accessToken } },
    );
  }
}
