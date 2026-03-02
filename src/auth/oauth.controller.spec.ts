import { OAuthController } from './oauth.controller';
import { OAuthStateStore } from './oauth-state.store';
import { FacebookGraphService } from './facebook-graph.service';
import { TokenEncryptionService } from './token-encryption.service';
import { UserAccountRepository } from '../database/user-account.repository';

describe('OAuthController', () => {
  let controller: OAuthController;
  let mockStateStore: jest.Mocked<OAuthStateStore>;
  let mockFacebookGraph: jest.Mocked<FacebookGraphService>;
  let mockTokenEncryption: jest.Mocked<TokenEncryptionService>;
  let mockUserAccountRepo: jest.Mocked<UserAccountRepository>;
  let mockBot: any;
  let mockRes: any;

  beforeEach(() => {
    mockStateStore = {
      generate: jest.fn(),
      validate: jest.fn(),
      cleanup: jest.fn(),
      onModuleDestroy: jest.fn(),
    } as any;

    mockFacebookGraph = {
      exchangeCodeForToken: jest.fn(),
      exchangeLongLivedToken: jest.fn(),
      discoverInstagramAccount: jest.fn(),
      refreshLongLivedToken: jest.fn(),
    } as any;

    mockTokenEncryption = {
      encrypt: jest.fn(),
      decrypt: jest.fn(),
    } as any;

    mockUserAccountRepo = {
      findByTelegramId: jest.fn(),
      upsert: jest.fn(),
      remove: jest.fn(),
      findTokensExpiringSoon: jest.fn(),
    } as any;

    mockBot = {
      telegram: {
        sendMessage: jest.fn().mockResolvedValue(undefined),
      },
    };

    mockRes = {
      status: jest.fn().mockReturnThis(),
      send: jest.fn().mockReturnThis(),
    };

    controller = new OAuthController(
      mockStateStore,
      mockFacebookGraph,
      mockTokenEncryption,
      mockUserAccountRepo,
      mockBot,
    );
  });

  describe('handleCallback — happy path', () => {
    it('should complete the full OAuth flow and return success HTML', async () => {
      mockStateStore.validate.mockReturnValue('chat-42');
      mockFacebookGraph.exchangeCodeForToken.mockResolvedValue('short-token');
      mockFacebookGraph.exchangeLongLivedToken.mockResolvedValue('long-token');
      mockFacebookGraph.discoverInstagramAccount.mockResolvedValue({
        igAccountId: 'ig-123',
        pageId: 'page-456',
      });
      mockTokenEncryption.encrypt.mockReturnValue('encrypted-token');
      mockUserAccountRepo.upsert.mockResolvedValue({} as any);

      await controller.handleCallback('auth-code', 'valid-state', mockRes);

      expect(mockStateStore.validate).toHaveBeenCalledWith('valid-state');
      expect(mockFacebookGraph.exchangeCodeForToken).toHaveBeenCalledWith('auth-code');
      expect(mockFacebookGraph.exchangeLongLivedToken).toHaveBeenCalledWith('short-token');
      expect(mockFacebookGraph.discoverInstagramAccount).toHaveBeenCalledWith('long-token');
      expect(mockTokenEncryption.encrypt).toHaveBeenCalledWith('long-token');
      expect(mockUserAccountRepo.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          telegramId: 'chat-42',
          encryptedAccessToken: 'encrypted-token',
          instagramBusinessAccountId: 'ig-123',
          facebookPageId: 'page-456',
        }),
      );
      expect(mockBot.telegram.sendMessage).toHaveBeenCalledWith(
        'chat-42',
        expect.stringContaining('Instagram connected successfully'),
      );
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.send).toHaveBeenCalledWith(expect.stringContaining('Instagram Connected'));
    });
  });

  describe('handleCallback — invalid state (400)', () => {
    it('should return 400 when state is invalid or expired', async () => {
      mockStateStore.validate.mockReturnValue(null);

      await controller.handleCallback('code', 'bad-state', mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.send).toHaveBeenCalledWith(
        expect.stringContaining('Invalid or Expired State'),
      );
      expect(mockFacebookGraph.exchangeCodeForToken).not.toHaveBeenCalled();
    });
  });

  describe('handleCallback — token exchange failure (400)', () => {
    it('should return 400 when code exchange fails', async () => {
      mockStateStore.validate.mockReturnValue('chat-1');
      mockFacebookGraph.exchangeCodeForToken.mockRejectedValue(
        new Error('Invalid authorization code'),
      );

      await controller.handleCallback('bad-code', 'state', mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.send).toHaveBeenCalledWith(
        expect.stringContaining('Invalid authorization code'),
      );
    });

    it('should return 400 when long-lived token exchange fails', async () => {
      mockStateStore.validate.mockReturnValue('chat-1');
      mockFacebookGraph.exchangeCodeForToken.mockResolvedValue('short-token');
      mockFacebookGraph.exchangeLongLivedToken.mockRejectedValue(
        new Error('Token exchange failed'),
      );

      await controller.handleCallback('code', 'state', mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.send).toHaveBeenCalledWith(
        expect.stringContaining('Token exchange failed'),
      );
    });
  });

  describe('handleCallback — no IG account found', () => {
    it('should return 400 with guidance when no IG business account exists', async () => {
      mockStateStore.validate.mockReturnValue('chat-1');
      mockFacebookGraph.exchangeCodeForToken.mockResolvedValue('short-token');
      mockFacebookGraph.exchangeLongLivedToken.mockResolvedValue('long-token');
      mockFacebookGraph.discoverInstagramAccount.mockRejectedValue(
        new Error('No Instagram Business Account found linked to any of your Facebook Pages.'),
      );

      await controller.handleCallback('code', 'state', mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.send).toHaveBeenCalledWith(
        expect.stringContaining('No Instagram Business Account Found'),
      );
    });

    it('should return 400 when no Facebook Pages found', async () => {
      mockStateStore.validate.mockReturnValue('chat-1');
      mockFacebookGraph.exchangeCodeForToken.mockResolvedValue('short-token');
      mockFacebookGraph.exchangeLongLivedToken.mockResolvedValue('long-token');
      mockFacebookGraph.discoverInstagramAccount.mockRejectedValue(
        new Error('No Facebook Pages found. Please ensure you manage at least one Facebook Page.'),
      );

      await controller.handleCallback('code', 'state', mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.send).toHaveBeenCalledWith(
        expect.stringContaining('No Instagram Business Account Found'),
      );
    });
  });

  describe('handleCallback — success HTML response', () => {
    it('should return HTML with success message and close instructions', async () => {
      mockStateStore.validate.mockReturnValue('chat-1');
      mockFacebookGraph.exchangeCodeForToken.mockResolvedValue('short');
      mockFacebookGraph.exchangeLongLivedToken.mockResolvedValue('long');
      mockFacebookGraph.discoverInstagramAccount.mockResolvedValue({
        igAccountId: 'ig-1',
        pageId: 'page-1',
      });
      mockTokenEncryption.encrypt.mockReturnValue('enc');
      mockUserAccountRepo.upsert.mockResolvedValue({} as any);

      await controller.handleCallback('code', 'state', mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(200);
      const html = mockRes.send.mock.calls[0][0];
      expect(html).toContain('Instagram Connected');
      expect(html).toContain('return to Telegram');
    });
  });

  describe('handleCallback — Telegram notification failure is non-fatal', () => {
    it('should still return success even if Telegram message fails', async () => {
      mockStateStore.validate.mockReturnValue('chat-1');
      mockFacebookGraph.exchangeCodeForToken.mockResolvedValue('short');
      mockFacebookGraph.exchangeLongLivedToken.mockResolvedValue('long');
      mockFacebookGraph.discoverInstagramAccount.mockResolvedValue({
        igAccountId: 'ig-1',
        pageId: 'page-1',
      });
      mockTokenEncryption.encrypt.mockReturnValue('enc');
      mockUserAccountRepo.upsert.mockResolvedValue({} as any);
      mockBot.telegram.sendMessage.mockRejectedValue(new Error('Bot blocked'));

      await controller.handleCallback('code', 'state', mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(200);
    });
  });
});
