import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

const GRAPH_API_BASE = 'https://graph.facebook.com/v18.0';

@Injectable()
export class FacebookGraphService {
  private readonly logger = new Logger(FacebookGraphService.name);
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly redirectUri: string;

  constructor(private readonly configService: ConfigService) {
    this.appId = this.configService.get<string>('FACEBOOK_APP_ID', '');
    this.appSecret = this.configService.get<string>('FACEBOOK_APP_SECRET', '');
    this.redirectUri = this.configService.get<string>('OAUTH_CALLBACK_URL', '');
  }

  /**
   * Exchange an authorization code for a short-lived access token.
   */
  async exchangeCodeForToken(code: string): Promise<string> {
    try {
      const response = await axios.get(`${GRAPH_API_BASE}/oauth/access_token`, {
        params: {
          client_id: this.appId,
          client_secret: this.appSecret,
          redirect_uri: this.redirectUri,
          code,
        },
      });
      return response.data.access_token;
    } catch (error) {
      const message =
        error?.response?.data?.error?.message || error.message || 'Unknown error';
      this.logger.error(`Failed to exchange code for token: ${message}`);
      throw new Error(`Failed to exchange authorization code: ${message}`);
    }
  }

  /**
   * Exchange a short-lived token for a long-lived token (~60 days).
   */
  async exchangeLongLivedToken(shortToken: string): Promise<string> {
    try {
      const response = await axios.get(`${GRAPH_API_BASE}/oauth/access_token`, {
        params: {
          grant_type: 'fb_exchange_token',
          client_id: this.appId,
          client_secret: this.appSecret,
          fb_exchange_token: shortToken,
        },
      });
      return response.data.access_token;
    } catch (error) {
      const message =
        error?.response?.data?.error?.message || error.message || 'Unknown error';
      this.logger.error(`Failed to exchange long-lived token: ${message}`);
      throw new Error(`Failed to exchange for long-lived token: ${message}`);
    }
  }

  /**
   * Discover the user's Instagram Business Account by querying their Facebook Pages.
   * Returns the first page that has a linked instagram_business_account.
   */
  async discoverInstagramAccount(
    longToken: string,
  ): Promise<{ igAccountId: string; pageId: string }> {
    try {
      const pagesResponse = await axios.get(`${GRAPH_API_BASE}/me/accounts`, {
        params: { access_token: longToken },
      });

      const pages: Array<{ id: string; name?: string }> =
        pagesResponse.data?.data || [];

      if (pages.length === 0) {
        throw new Error(
          'No Facebook Pages found. Please ensure you manage at least one Facebook Page.',
        );
      }

      for (const page of pages) {
        const pageDetailResponse = await axios.get(
          `${GRAPH_API_BASE}/${page.id}`,
          {
            params: {
              fields: 'instagram_business_account',
              access_token: longToken,
            },
          },
        );

        const igAccount =
          pageDetailResponse.data?.instagram_business_account?.id;
        if (igAccount) {
          return { igAccountId: igAccount, pageId: page.id };
        }
      }

      throw new Error(
        'No Instagram Business Account found linked to any of your Facebook Pages. ' +
          'Please connect an Instagram Business or Creator account to a Facebook Page.',
      );
    } catch (error) {
      if (error.message?.includes('No Instagram Business Account') ||
          error.message?.includes('No Facebook Pages found')) {
        throw error;
      }
      const message =
        error?.response?.data?.error?.message || error.message || 'Unknown error';
      this.logger.error(`Failed to discover Instagram account: ${message}`);
      throw new Error(`Failed to discover Instagram account: ${message}`);
    }
  }

  /**
   * Refresh a long-lived token to get a new long-lived token.
   */
  async refreshLongLivedToken(currentToken: string): Promise<string> {
    try {
      const response = await axios.get(`${GRAPH_API_BASE}/oauth/access_token`, {
        params: {
          grant_type: 'fb_exchange_token',
          client_id: this.appId,
          client_secret: this.appSecret,
          fb_exchange_token: currentToken,
        },
      });
      return response.data.access_token;
    } catch (error) {
      const message =
        error?.response?.data?.error?.message || error.message || 'Unknown error';
      this.logger.error(`Failed to refresh long-lived token: ${message}`);
      throw new Error(`Failed to refresh long-lived token: ${message}`);
    }
  }
}
