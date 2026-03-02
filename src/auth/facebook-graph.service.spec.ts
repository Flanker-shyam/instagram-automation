import { ConfigService } from '@nestjs/config';
import { FacebookGraphService } from './facebook-graph.service';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('FacebookGraphService', () => {
  let service: FacebookGraphService;

  beforeEach(() => {
    jest.clearAllMocks();
    const mockConfigService = {
      get: jest.fn().mockImplementation((key: string, defaultValue?: string) => {
        const config: Record<string, string> = {
          FACEBOOK_APP_ID: 'test-app-id',
          FACEBOOK_APP_SECRET: 'test-app-secret',
          OAUTH_CALLBACK_URL: 'https://example.com/auth/instagram/callback',
        };
        return config[key] ?? defaultValue ?? '';
      }),
    } as unknown as ConfigService;
    service = new FacebookGraphService(mockConfigService);
  });

  describe('exchangeCodeForToken', () => {
    it('should return the access token on success', async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: { access_token: 'short-lived-token-123' },
      });

      const token = await service.exchangeCodeForToken('auth-code-xyz');

      expect(token).toBe('short-lived-token-123');
      expect(mockedAxios.get).toHaveBeenCalledWith(
        'https://graph.facebook.com/v18.0/oauth/access_token',
        expect.objectContaining({
          params: expect.objectContaining({
            client_id: 'test-app-id',
            client_secret: 'test-app-secret',
            code: 'auth-code-xyz',
          }),
        }),
      );
    });

    it('should throw with Facebook error message on failure', async () => {
      mockedAxios.get.mockRejectedValueOnce({
        response: { data: { error: { message: 'Invalid code' } } },
      });

      await expect(service.exchangeCodeForToken('bad-code')).rejects.toThrow(
        'Failed to exchange authorization code: Invalid code',
      );
    });

    it('should throw with generic message when no response data', async () => {
      mockedAxios.get.mockRejectedValueOnce(new Error('Network error'));

      await expect(service.exchangeCodeForToken('code')).rejects.toThrow(
        'Failed to exchange authorization code: Network error',
      );
    });
  });

  describe('exchangeLongLivedToken', () => {
    it('should return the long-lived token on success', async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: { access_token: 'long-lived-token-456' },
      });

      const token = await service.exchangeLongLivedToken('short-token');

      expect(token).toBe('long-lived-token-456');
      expect(mockedAxios.get).toHaveBeenCalledWith(
        'https://graph.facebook.com/v18.0/oauth/access_token',
        expect.objectContaining({
          params: expect.objectContaining({
            grant_type: 'fb_exchange_token',
            fb_exchange_token: 'short-token',
          }),
        }),
      );
    });

    it('should throw on failure', async () => {
      mockedAxios.get.mockRejectedValueOnce(new Error('Token expired'));

      await expect(service.exchangeLongLivedToken('bad-token')).rejects.toThrow(
        'Failed to exchange for long-lived token: Token expired',
      );
    });
  });

  describe('discoverInstagramAccount', () => {
    it('should return the first page with an IG business account', async () => {
      // /me/accounts
      mockedAxios.get.mockResolvedValueOnce({
        data: { data: [{ id: 'page-1' }, { id: 'page-2' }] },
      });
      // page-1 has no IG account
      mockedAxios.get.mockResolvedValueOnce({
        data: {},
      });
      // page-2 has an IG account
      mockedAxios.get.mockResolvedValueOnce({
        data: { instagram_business_account: { id: 'ig-account-2' } },
      });

      const result = await service.discoverInstagramAccount('long-token');

      expect(result).toEqual({ igAccountId: 'ig-account-2', pageId: 'page-2' });
    });

    /**
     * Property 8: first match selection
     * When multiple pages have IG accounts, the first one found is returned.
     */
    it('Property 8: should select the first page with an IG business account', async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: { data: [{ id: 'page-A' }, { id: 'page-B' }, { id: 'page-C' }] },
      });
      // page-A has IG account
      mockedAxios.get.mockResolvedValueOnce({
        data: { instagram_business_account: { id: 'ig-A' } },
      });

      const result = await service.discoverInstagramAccount('token');

      expect(result).toEqual({ igAccountId: 'ig-A', pageId: 'page-A' });
      // Should NOT have queried page-B or page-C
      expect(mockedAxios.get).toHaveBeenCalledTimes(2);
    });

    it('should throw when no Facebook Pages found', async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: { data: [] },
      });

      await expect(service.discoverInstagramAccount('token')).rejects.toThrow(
        'No Facebook Pages found',
      );
    });

    it('should throw when no pages have IG business accounts', async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: { data: [{ id: 'page-1' }] },
      });
      mockedAxios.get.mockResolvedValueOnce({ data: {} });

      await expect(service.discoverInstagramAccount('token')).rejects.toThrow(
        'No Instagram Business Account found',
      );
    });

    it('should throw on API error', async () => {
      mockedAxios.get.mockRejectedValueOnce({
        response: { data: { error: { message: 'Rate limited' } } },
      });

      await expect(service.discoverInstagramAccount('token')).rejects.toThrow(
        'Failed to discover Instagram account: Rate limited',
      );
    });
  });

  describe('refreshLongLivedToken', () => {
    it('should return a new long-lived token on success', async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: { access_token: 'refreshed-token-789' },
      });

      const token = await service.refreshLongLivedToken('current-token');

      expect(token).toBe('refreshed-token-789');
    });

    it('should throw on failure', async () => {
      mockedAxios.get.mockRejectedValueOnce(new Error('Refresh failed'));

      await expect(service.refreshLongLivedToken('token')).rejects.toThrow(
        'Failed to refresh long-lived token: Refresh failed',
      );
    });
  });
});
