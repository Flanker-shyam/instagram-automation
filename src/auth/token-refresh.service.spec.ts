import { TokenRefreshService } from './token-refresh.service';
import { UserAccountRepository } from '../database/user-account.repository';
import { FacebookGraphService } from './facebook-graph.service';
import { TokenEncryptionService } from './token-encryption.service';
import { UserAccount } from '../common/entities/user-account.entity';

describe('TokenRefreshService', () => {
  let service: TokenRefreshService;
  let mockUserAccountRepo: jest.Mocked<UserAccountRepository>;
  let mockFacebookGraph: jest.Mocked<FacebookGraphService>;
  let mockTokenEncryption: jest.Mocked<TokenEncryptionService>;
  let mockBot: any;

  beforeEach(() => {
    mockUserAccountRepo = {
      findByTelegramId: jest.fn(),
      upsert: jest.fn().mockResolvedValue({} as any),
      remove: jest.fn(),
      findTokensExpiringSoon: jest.fn(),
    } as any;

    mockFacebookGraph = {
      exchangeCodeForToken: jest.fn(),
      exchangeLongLivedToken: jest.fn(),
      discoverInstagramAccount: jest.fn(),
      refreshLongLivedToken: jest.fn(),
    } as any;

    mockTokenEncryption = {
      encrypt: jest.fn().mockReturnValue('new-encrypted-token'),
      decrypt: jest.fn().mockReturnValue('decrypted-current-token'),
    } as any;

    mockBot = {
      telegram: {
        sendMessage: jest.fn().mockResolvedValue(undefined),
      },
    };

    service = new TokenRefreshService(
      mockUserAccountRepo,
      mockFacebookGraph,
      mockTokenEncryption,
      mockBot,
    );
  });

  function makeAccount(overrides: Partial<UserAccount> = {}): UserAccount {
    return {
      id: 'uuid-1',
      telegramId: 'user-1',
      encryptedAccessToken: 'encrypted-token',
      instagramBusinessAccountId: 'ig-1',
      facebookPageId: 'page-1',
      tokenIssuedAt: new Date(),
      consecutiveRefreshFailures: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    } as UserAccount;
  }

  describe('successful refresh flow', () => {
    it('should decrypt, refresh, encrypt, and update the account', async () => {
      const account = makeAccount();
      mockUserAccountRepo.findTokensExpiringSoon.mockResolvedValue([account]);
      mockFacebookGraph.refreshLongLivedToken.mockResolvedValue('new-long-lived-token');

      await service.refreshExpiringTokens();

      expect(mockTokenEncryption.decrypt).toHaveBeenCalledWith('encrypted-token');
      expect(mockFacebookGraph.refreshLongLivedToken).toHaveBeenCalledWith('decrypted-current-token');
      expect(mockTokenEncryption.encrypt).toHaveBeenCalledWith('new-long-lived-token');
      expect(mockUserAccountRepo.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          telegramId: 'user-1',
          encryptedAccessToken: 'new-encrypted-token',
          consecutiveRefreshFailures: 0,
        }),
      );
    });

    it('should do nothing when no tokens are expiring', async () => {
      mockUserAccountRepo.findTokensExpiringSoon.mockResolvedValue([]);

      await service.refreshExpiringTokens();

      expect(mockFacebookGraph.refreshLongLivedToken).not.toHaveBeenCalled();
    });
  });

  describe('error logging on failure', () => {
    it('should increment failure counter on refresh error', async () => {
      const account = makeAccount({ consecutiveRefreshFailures: 0 });
      mockUserAccountRepo.findTokensExpiringSoon.mockResolvedValue([account]);
      mockFacebookGraph.refreshLongLivedToken.mockRejectedValue(new Error('API down'));

      await service.refreshExpiringTokens();

      expect(mockUserAccountRepo.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          telegramId: 'user-1',
          consecutiveRefreshFailures: 1,
        }),
      );
    });

    it('should handle query failure gracefully', async () => {
      mockUserAccountRepo.findTokensExpiringSoon.mockRejectedValue(new Error('DB error'));

      // Should not throw
      await expect(service.refreshExpiringTokens()).resolves.not.toThrow();
    });
  });

  describe('Property 15: 3-failure notification threshold', () => {
    it('should NOT notify user when failures < 3', async () => {
      const account = makeAccount({ consecutiveRefreshFailures: 1 });
      mockUserAccountRepo.findTokensExpiringSoon.mockResolvedValue([account]);
      mockFacebookGraph.refreshLongLivedToken.mockRejectedValue(new Error('fail'));

      await service.refreshExpiringTokens();

      // failures goes from 1 to 2, which is < 3
      expect(mockBot.telegram.sendMessage).not.toHaveBeenCalled();
    });

    it('should notify user when failures reach 3', async () => {
      const account = makeAccount({ consecutiveRefreshFailures: 2 });
      mockUserAccountRepo.findTokensExpiringSoon.mockResolvedValue([account]);
      mockFacebookGraph.refreshLongLivedToken.mockRejectedValue(new Error('fail'));

      await service.refreshExpiringTokens();

      // failures goes from 2 to 3, which triggers notification
      expect(mockBot.telegram.sendMessage).toHaveBeenCalledWith(
        'user-1',
        expect.stringContaining('/connect'),
      );
    });

    it('should notify user when failures exceed 3', async () => {
      const account = makeAccount({ consecutiveRefreshFailures: 5 });
      mockUserAccountRepo.findTokensExpiringSoon.mockResolvedValue([account]);
      mockFacebookGraph.refreshLongLivedToken.mockRejectedValue(new Error('fail'));

      await service.refreshExpiringTokens();

      // failures goes from 5 to 6, which is >= 3
      expect(mockBot.telegram.sendMessage).toHaveBeenCalledWith(
        'user-1',
        expect.stringContaining('Instagram connection needs attention'),
      );
    });

    it('should handle notification failure gracefully', async () => {
      const account = makeAccount({ consecutiveRefreshFailures: 2 });
      mockUserAccountRepo.findTokensExpiringSoon.mockResolvedValue([account]);
      mockFacebookGraph.refreshLongLivedToken.mockRejectedValue(new Error('fail'));
      mockBot.telegram.sendMessage.mockRejectedValue(new Error('Bot blocked'));

      // Should not throw even if notification fails
      await expect(service.refreshExpiringTokens()).resolves.not.toThrow();
    });
  });
});
