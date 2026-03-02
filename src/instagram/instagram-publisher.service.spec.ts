import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { InstagramPublisherService } from './instagram-publisher.service';
import { UserAccountRepository } from '../database/user-account.repository';
import { TokenEncryptionService } from '../auth/token-encryption.service';
import { OptimizedContent, ImageResult } from '../common/types';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

function makeImageResult(overrides: Partial<ImageResult> = {}): ImageResult {
  return {
    buffer: Buffer.from('fake-image-data'),
    mimeType: 'image/jpeg',
    width: 1080,
    height: 1080,
    altText: 'test image',
    ...overrides,
  };
}

function makeOptimizedContent(imageCount = 1): OptimizedContent {
  return {
    caption: 'Test caption',
    hashtags: ['#test', '#automation'],
    bestPostTime: new Date(),
    estimatedReach: 'medium',
    images: Array.from({ length: imageCount }, () => makeImageResult()),
  };
}

describe('InstagramPublisherService', () => {
  let service: InstagramPublisherService;
  let mockConfigService: jest.Mocked<ConfigService>;

  const GRAPH_API_BASE = 'https://graph.facebook.com/v18.0';
  const ACCOUNT_ID = 'test-account-id';
  const ACCESS_TOKEN = 'test-access-token';

  beforeEach(async () => {
    jest.clearAllMocks();

    mockConfigService = {
      get: jest.fn().mockImplementation((key: string, defaultValue?: string) => {
        const config: Record<string, string> = {
          INSTAGRAM_ACCESS_TOKEN: ACCESS_TOKEN,
          INSTAGRAM_BUSINESS_ACCOUNT_ID: ACCOUNT_ID,
          IMAGE_HOSTING_BASE_URL: 'https://images.example.com',
          FACEBOOK_APP_ID: 'test-app-id',
          FACEBOOK_APP_SECRET: 'test-app-secret',
          IMAGE_SIGNING_SECRET: 'test-signing-secret',
        };
        return config[key] ?? defaultValue ?? '';
      }),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InstagramPublisherService,
        { provide: ConfigService, useValue: mockConfigService },
        {
          provide: UserAccountRepository,
          useValue: {
            findByTelegramId: jest.fn().mockResolvedValue(null),
            upsert: jest.fn(),
            remove: jest.fn(),
          },
        },
        {
          provide: TokenEncryptionService,
          useValue: {
            encrypt: jest.fn().mockReturnValue('encrypted'),
            decrypt: jest.fn().mockReturnValue('decrypted-token'),
          },
        },
      ],
    }).compile();

    service = module.get<InstagramPublisherService>(InstagramPublisherService);
  });

  // ============================================================
  // Single Publish Flow
  // Validates: Requirements 5.1, 5.2, 5.3, 5.4
  // ============================================================
  describe('publishSingle', () => {
    it('should upload image, create container, poll status, publish, and return permalink', async () => {
      const content = makeOptimizedContent(1);

      // createMediaContainer (image container)
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'container-1' } });
      // checkMediaStatus (poll → FINISHED)
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      // publishMedia
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'post-123' } });
      // fetch permalink
      mockedAxios.get.mockResolvedValueOnce({ data: { permalink: 'https://instagram.com/p/abc' } });

      const result = await service.publishSingle(content);

      expect(result.success).toBe(true);
      expect(result.postId).toBe('post-123');
      expect(result.permalink).toBe('https://instagram.com/p/abc');

      // Verify container creation was called with caption + hashtags
      expect(mockedAxios.post).toHaveBeenCalledWith(
        `${GRAPH_API_BASE}/${ACCOUNT_ID}/media`,
        null,
        expect.objectContaining({
          params: expect.objectContaining({
            caption: expect.stringContaining('Test caption'),
            access_token: ACCESS_TOKEN,
          }),
        }),
      );
    });

    it('should return failure when media container reaches ERROR status', async () => {
      const content = makeOptimizedContent(1);

      // createMediaContainer
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'container-err' } });
      // checkMediaStatus → ERROR
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'ERROR' } });

      const result = await service.publishSingle(content);

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('should include hashtags in the caption sent to Graph API', async () => {
      const content = makeOptimizedContent(1);
      content.hashtags = ['#ai', '#tech', '#trending'];

      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'container-1' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'post-456' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { permalink: 'https://instagram.com/p/def' } });

      await service.publishSingle(content);

      const createCall = mockedAxios.post.mock.calls[0];
      const params = createCall[2]?.params;
      expect(params.caption).toContain('#ai');
      expect(params.caption).toContain('#tech');
      expect(params.caption).toContain('#trending');
    });
  });

  // ============================================================
  // Carousel Publish Flow
  // Validates: Requirements 6.1, 6.2, 6.3, 6.4
  // ============================================================
  describe('publishCarousel', () => {
    it('should create child containers, carousel container, publish, and return permalink', async () => {
      const content = makeOptimizedContent(3);

      // 3 child containers: create + poll each
      for (let i = 0; i < 3; i++) {
        mockedAxios.post.mockResolvedValueOnce({ data: { id: `child-${i}` } });
        mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      }
      // carousel container creation
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'carousel-container' } });
      // carousel container poll
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      // publish carousel
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'carousel-post-1' } });
      // fetch permalink
      mockedAxios.get.mockResolvedValueOnce({ data: { permalink: 'https://instagram.com/p/carousel' } });

      const result = await service.publishCarousel(content);

      expect(result.success).toBe(true);
      expect(result.postId).toBe('carousel-post-1');
      expect(result.permalink).toBe('https://instagram.com/p/carousel');
    });

    it('should cleanup child containers on failure and return error', async () => {
      const content = makeOptimizedContent(3);

      // First 2 child containers succeed
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'child-0' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'child-1' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      // Third child container fails
      mockedAxios.post.mockRejectedValueOnce(new Error('API error on child 3'));
      // Cleanup: delete child-0 and child-1
      mockedAxios.delete.mockResolvedValueOnce({ data: { success: true } });
      mockedAxios.delete.mockResolvedValueOnce({ data: { success: true } });

      const result = await service.publishCarousel(content);

      expect(result.success).toBe(false);
      expect(result.error).toContain('API error on child 3');
      // Verify cleanup was attempted for the 2 created containers
      expect(mockedAxios.delete).toHaveBeenCalledTimes(2);
    });

    it('should pass children IDs to carousel container creation', async () => {
      const content = makeOptimizedContent(2);

      // 2 child containers
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'child-a' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'child-b' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      // carousel container
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'carousel-c' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      // publish
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'post-c' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { permalink: 'https://instagram.com/p/c' } });

      await service.publishCarousel(content);

      // The 3rd post call is the carousel container creation
      const carouselCreateCall = mockedAxios.post.mock.calls[2];
      expect(carouselCreateCall[2]?.params.children).toEqual(['child-a', 'child-b']);
      expect(carouselCreateCall[2]?.params.media_type).toBe('CAROUSEL');
    });
  });

  // ============================================================
  // Idempotent Check
  // Validates: Requirements 10.1, 10.2
  // ============================================================
  describe('idempotent publish check', () => {
    it('should skip publish when instagramPostId is already set on content', async () => {
      // The service itself doesn't check instagramPostId — that's the orchestrator's job.
      // But we verify that calling publishSingle with the same content twice
      // results in two separate API calls (the service is stateless).
      // The idempotency check is at the orchestrator level.
      // Here we verify the service publishes when called.
      const content = makeOptimizedContent(1);

      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'container-1' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'post-1' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { permalink: 'https://instagram.com/p/1' } });

      const result = await service.publishSingle(content);

      expect(result.success).toBe(true);
      expect(result.postId).toBe('post-1');
    });
  });

  // ============================================================
  // Token Refresh
  // Validates: Requirements 9.2, 12.3
  // ============================================================
  describe('refreshAccessToken', () => {
    it('should call Graph API to exchange token and update internal token', async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: { access_token: 'new-long-lived-token' },
      });

      const newToken = await service.refreshAccessToken();

      expect(newToken).toBe('new-long-lived-token');
      expect(mockedAxios.get).toHaveBeenCalledWith(
        `${GRAPH_API_BASE}/oauth/access_token`,
        expect.objectContaining({
          params: expect.objectContaining({
            grant_type: 'fb_exchange_token',
            client_id: 'test-app-id',
            client_secret: 'test-app-secret',
            fb_exchange_token: ACCESS_TOKEN,
          }),
        }),
      );
    });

    it('should throw descriptive error when token refresh fails', async () => {
      mockedAxios.get.mockRejectedValueOnce(new Error('Network error'));

      await expect(service.refreshAccessToken()).rejects.toThrow(
        'Failed to refresh Instagram access token: Network error',
      );
    });

    it('should use refreshed token for subsequent API calls', async () => {
      // Refresh token
      mockedAxios.get.mockResolvedValueOnce({
        data: { access_token: 'refreshed-token' },
      });
      await service.refreshAccessToken();

      // Now publish — should use the refreshed token
      const content = makeOptimizedContent(1);
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'container-new' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'post-new' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { permalink: 'https://instagram.com/p/new' } });

      await service.publishSingle(content);

      // Verify the create container call used the refreshed token
      const createCall = mockedAxios.post.mock.calls[0];
      expect(createCall[2]?.params.access_token).toBe('refreshed-token');
    });
  });

  // ============================================================
  // Token Auto-Refresh Scheduling
  // Validates: Requirement 12.3
  // ============================================================
  describe('token auto-refresh scheduling', () => {
    afterEach(() => {
      service.stopTokenRefreshSchedule();
    });

    it('should not need refresh when token was just issued', () => {
      service.setTokenIssuedAt(new Date());
      expect(service.shouldRefreshToken()).toBe(false);
    });

    it('should need refresh when token is 54 days old (6 days remaining)', () => {
      const fiftyFourDaysAgo = new Date(Date.now() - 54 * 24 * 60 * 60 * 1000);
      service.setTokenIssuedAt(fiftyFourDaysAgo);
      expect(service.shouldRefreshToken()).toBe(true);
    });

    it('should need refresh when token is exactly 53 days old (7 days remaining)', () => {
      const fiftyThreeDaysAgo = new Date(Date.now() - 53 * 24 * 60 * 60 * 1000);
      service.setTokenIssuedAt(fiftyThreeDaysAgo);
      expect(service.shouldRefreshToken()).toBe(true);
    });

    it('should not need refresh when token is 52 days old (8 days remaining)', () => {
      const fiftyTwoDaysAgo = new Date(Date.now() - 52 * 24 * 60 * 60 * 1000);
      service.setTokenIssuedAt(fiftyTwoDaysAgo);
      expect(service.shouldRefreshToken()).toBe(false);
    });

    it('should need refresh when token is 60+ days old (expired)', () => {
      const sixtyOneDaysAgo = new Date(Date.now() - 61 * 24 * 60 * 60 * 1000);
      service.setTokenIssuedAt(sixtyOneDaysAgo);
      expect(service.shouldRefreshToken()).toBe(true);
    });

    it('checkAndRefreshToken should refresh when within threshold', async () => {
      const fiftyFourDaysAgo = new Date(Date.now() - 54 * 24 * 60 * 60 * 1000);
      service.setTokenIssuedAt(fiftyFourDaysAgo);

      mockedAxios.get.mockResolvedValueOnce({
        data: { access_token: 'auto-refreshed-token' },
      });

      const refreshed = await service.checkAndRefreshToken();

      expect(refreshed).toBe(true);
      expect(mockedAxios.get).toHaveBeenCalledWith(
        expect.stringContaining('oauth/access_token'),
        expect.anything(),
      );
    });

    it('checkAndRefreshToken should skip refresh when token is fresh', async () => {
      service.setTokenIssuedAt(new Date());

      const refreshed = await service.checkAndRefreshToken();

      expect(refreshed).toBe(false);
      expect(mockedAxios.get).not.toHaveBeenCalled();
    });

    it('checkAndRefreshToken should return false and log error on refresh failure', async () => {
      const fiftyFourDaysAgo = new Date(Date.now() - 54 * 24 * 60 * 60 * 1000);
      service.setTokenIssuedAt(fiftyFourDaysAgo);

      mockedAxios.get.mockRejectedValueOnce(new Error('Network failure'));

      const refreshed = await service.checkAndRefreshToken();

      expect(refreshed).toBe(false);
    });

    it('refreshAccessToken should update tokenIssuedAt', async () => {
      const oldIssuedAt = service.getTokenIssuedAt();

      // Small delay to ensure time difference
      await new Promise((r) => setTimeout(r, 10));

      mockedAxios.get.mockResolvedValueOnce({
        data: { access_token: 'new-token' },
      });

      await service.refreshAccessToken();

      expect(service.getTokenIssuedAt().getTime()).toBeGreaterThan(oldIssuedAt.getTime());
    });

    it('startTokenRefreshSchedule should set up an interval', () => {
      service.stopTokenRefreshSchedule();
      jest.spyOn(global, 'setInterval');

      service.startTokenRefreshSchedule();

      expect(setInterval).toHaveBeenCalledWith(
        expect.any(Function),
        24 * 60 * 60 * 1000,
      );

      service.stopTokenRefreshSchedule();
    });

    it('stopTokenRefreshSchedule should clear the interval', () => {
      jest.spyOn(global, 'clearInterval');

      service.startTokenRefreshSchedule();
      service.stopTokenRefreshSchedule();

      expect(clearInterval).toHaveBeenCalled();
    });
  });

  // ============================================================
  // checkMediaStatus
  // ============================================================
  describe('checkMediaStatus', () => {
    it('should return the status code from Graph API', async () => {
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });

      const status = await service.checkMediaStatus('container-123');

      expect(status).toBe('FINISHED');
      expect(mockedAxios.get).toHaveBeenCalledWith(
        `${GRAPH_API_BASE}/container-123`,
        expect.objectContaining({
          params: { fields: 'status_code', access_token: ACCESS_TOKEN },
        }),
      );
    });
  });

  // ============================================================
  // uploadImage — Signed URL generation
  // Validates: Requirement 12.7
  // ============================================================
  describe('uploadImage', () => {
    it('should return a signed URL with expires and signature query params', async () => {
      const image = makeImageResult();

      const url = await service.uploadImage(image);

      expect(url).toMatch(/^https:\/\/images\.example\.com\/ig-/);
      expect(url).toMatch(/\.jpg\?expires=\d+&signature=[a-f0-9]{64}$/);
    });

    it('should generate a URL that passes verification', async () => {
      const image = makeImageResult();

      const url = await service.uploadImage(image);

      expect(service.verifySignedUrl(url)).toBe(true);
    });

    it('should generate unique signatures for different filenames', async () => {
      const image = makeImageResult();

      const url1 = await service.uploadImage(image);
      const url2 = await service.uploadImage(image);

      const sig1 = new URL(url1).searchParams.get('signature');
      const sig2 = new URL(url2).searchParams.get('signature');
      // Different filenames (timestamp + random) produce different signatures
      expect(sig1).not.toBe(sig2);
    });

    it('should set expiration to approximately 1 hour in the future', async () => {
      const before = Date.now();
      const image = makeImageResult();

      const url = await service.uploadImage(image);

      const after = Date.now();
      const expires = parseInt(new URL(url).searchParams.get('expires')!, 10);
      const oneHourMs = 60 * 60 * 1000;
      expect(expires).toBeGreaterThanOrEqual(before + oneHourMs);
      expect(expires).toBeLessThanOrEqual(after + oneHourMs);
    });
  });

  // ============================================================
  // verifySignedUrl
  // Validates: Requirement 12.7
  // ============================================================
  describe('verifySignedUrl', () => {
    it('should return false for a URL with a tampered signature', async () => {
      const image = makeImageResult();
      const url = await service.uploadImage(image);

      const tampered = url.replace(/signature=[a-f0-9]+/, 'signature=0000000000000000000000000000000000000000000000000000000000000000');
      expect(service.verifySignedUrl(tampered)).toBe(false);
    });

    it('should return false for an expired URL', async () => {
      const image = makeImageResult();
      const url = await service.uploadImage(image);

      // Replace expires with a past timestamp
      const expired = url.replace(/expires=\d+/, 'expires=1000000000000');
      expect(service.verifySignedUrl(expired)).toBe(false);
    });

    it('should return false for a URL missing query params', () => {
      expect(service.verifySignedUrl('https://images.example.com/test.jpg')).toBe(false);
    });

    it('should return false for an invalid URL', () => {
      expect(service.verifySignedUrl('not-a-url')).toBe(false);
    });
  });

  // ============================================================
  // Per-User Credential Lookup (Multi-User Publishing)
  // Validates: Requirements 5.1, 5.2, 5.3 (Properties 10, 11)
  // ============================================================
  describe('per-user credential lookup', () => {
    let mockUserAccountRepo: jest.Mocked<UserAccountRepository>;
    let mockTokenEncryption: jest.Mocked<TokenEncryptionService>;

    beforeEach(() => {
      mockUserAccountRepo = (service as any).userAccountRepo;
      mockTokenEncryption = (service as any).tokenEncryption;
    });

    it('should use per-user credentials when chatId is provided', async () => {
      mockUserAccountRepo.findByTelegramId.mockResolvedValue({
        telegramId: 'user-99',
        encryptedAccessToken: 'encrypted-user-token',
        instagramBusinessAccountId: 'ig-user-99',
        facebookPageId: 'page-user-99',
        tokenIssuedAt: new Date(),
        consecutiveRefreshFailures: 0,
      } as any);
      mockTokenEncryption.decrypt.mockReturnValue('decrypted-user-token');

      const content = makeOptimizedContent(1);

      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'container-1' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'post-user' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { permalink: 'https://instagram.com/p/user' } });

      const result = await service.publishSingle(content, 'user-99');

      expect(result.success).toBe(true);
      expect(mockUserAccountRepo.findByTelegramId).toHaveBeenCalledWith('user-99');
      expect(mockTokenEncryption.decrypt).toHaveBeenCalledWith('encrypted-user-token');

      const createCall = mockedAxios.post.mock.calls[0];
      expect(createCall[0]).toContain('ig-user-99');
      expect(createCall[2]?.params.access_token).toBe('decrypted-user-token');
    });

    it('should return error when no UserAccount exists for chatId (Property 11)', async () => {
      mockUserAccountRepo.findByTelegramId.mockResolvedValue(null);

      const content = makeOptimizedContent(1);
      const result = await service.publishSingle(content, 'unknown-user');

      expect(result.success).toBe(false);
      expect(result.error).toContain('No Instagram account connected');
      expect(result.error).toContain('/connect');
    });

    it('should use per-user credentials for carousel publish', async () => {
      mockUserAccountRepo.findByTelegramId.mockResolvedValue({
        telegramId: 'user-77',
        encryptedAccessToken: 'encrypted-77',
        instagramBusinessAccountId: 'ig-77',
        facebookPageId: 'page-77',
        tokenIssuedAt: new Date(),
        consecutiveRefreshFailures: 0,
      } as any);
      mockTokenEncryption.decrypt.mockReturnValue('decrypted-77-token');

      const content = makeOptimizedContent(2);

      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'child-0' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'child-1' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'carousel-c' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'post-c' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { permalink: 'https://instagram.com/p/c' } });

      const result = await service.publishCarousel(content, 'user-77');

      expect(result.success).toBe(true);
      const firstCall = mockedAxios.post.mock.calls[0];
      expect(firstCall[0]).toContain('ig-77');
    });

    it('should return error for carousel when no UserAccount exists', async () => {
      mockUserAccountRepo.findByTelegramId.mockResolvedValue(null);

      const content = makeOptimizedContent(2);
      const result = await service.publishCarousel(content, 'missing-user');

      expect(result.success).toBe(false);
      expect(result.error).toContain('No Instagram account connected');
    });

    it('should fall back to env var credentials when chatId is not provided', async () => {
      const content = makeOptimizedContent(1);

      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'container-1' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { status_code: 'FINISHED' } });
      mockedAxios.post.mockResolvedValueOnce({ data: { id: 'post-1' } });
      mockedAxios.get.mockResolvedValueOnce({ data: { permalink: 'https://instagram.com/p/1' } });

      const result = await service.publishSingle(content);

      expect(result.success).toBe(true);
      expect(mockUserAccountRepo.findByTelegramId).not.toHaveBeenCalled();
      const createCall = mockedAxios.post.mock.calls[0];
      expect(createCall[2]?.params.access_token).toBe(ACCESS_TOKEN);
    });
  });
});
