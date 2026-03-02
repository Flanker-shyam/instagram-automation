import * as fc from 'fast-check';
import { TelegramBotService } from './telegram-bot.service';
import { OrchestratorService } from '../orchestrator/orchestrator.service';
import { OAuthStateStore } from '../auth/oauth-state.store';
import { UserAccountRepository } from '../database/user-account.repository';
import { ConfigService } from '@nestjs/config';
import { RATE_LIMIT } from '../common/constants';

function createService(): TelegramBotService {
  return new TelegramBotService(
    {} as OrchestratorService,
    {} as OAuthStateStore,
    {} as UserAccountRepository,
    {} as ConfigService,
  );
}

// --- Arbitraries ---

/** Alphanumeric topic: 1-100 chars, no special chars that would be sanitized */
const safeTopicArb = fc
  .stringMatching(/^[A-Za-z0-9 ]{1,80}$/)
  .filter((s) => s.trim().length > 0)
  .map((s) => s.trim());

/** Style values that don't conflict with flag parsing */
const styleArb = fc.constantFrom('bold', 'minimalist', 'professional', 'casual', 'educational');

/** Slide count: 2-10 */
const slideCountArb = fc.integer({ min: 2, max: 10 });

/** Future ISO datetime for --at flag */
const futureDateArb = fc
  .integer({ min: 1, max: 365 })
  .map((daysAhead) => {
    const d = new Date(Date.now() + daysAhead * 86_400_000);
    return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  });

/** Chat ID */
const chatIdArb = fc.stringMatching(/^[0-9]{1,15}$/);

/** User ID for rate limiting tests */
const userIdArb = fc.stringMatching(/^user-[0-9]{1,6}$/);

// ============================================================
// Property 1: Command Parsing Round-Trip
// For any valid topic string, parsing a /post command and extracting
// the topic produces the original topic.
// **Validates: Requirements 1.1, 1.2, 1.5**
// ============================================================

describe('Property 1: Command Parsing Round-Trip', () => {
  let service: TelegramBotService;

  beforeEach(() => {
    service = createService();
  });

  it('for any safe topic, /post <topic> round-trips the topic', () => {
    fc.assert(
      fc.property(chatIdArb, safeTopicArb, (chatId, topic) => {
        const commandStr = `/post ${topic}`;
        const parsed = service.parseCommand(chatId, commandStr, '/post');

        expect(parsed).not.toBeNull();
        expect(parsed!.chatId).toBe(chatId);
        expect(parsed!.topic).toBe(topic);
        expect(parsed!.postType).toBe('auto');
      }),
      { numRuns: 200 },
    );
  });

  it('for any safe topic with --style, the topic and style are preserved', () => {
    fc.assert(
      fc.property(chatIdArb, safeTopicArb, styleArb, (chatId, topic, style) => {
        const commandStr = `/post ${topic} --style ${style}`;
        const parsed = service.parseCommand(chatId, commandStr, '/post');

        expect(parsed).not.toBeNull();
        expect(parsed!.topic).toBe(topic);
        expect(parsed!.style).toBe(style);
      }),
      { numRuns: 200 },
    );
  });

  it('for any safe topic with --slides, the topic and slideCount are preserved', () => {
    fc.assert(
      fc.property(chatIdArb, safeTopicArb, slideCountArb, (chatId, topic, slides) => {
        const commandStr = `/post ${topic} --slides ${slides}`;
        const parsed = service.parseCommand(chatId, commandStr, '/post');

        expect(parsed).not.toBeNull();
        expect(parsed!.topic).toBe(topic);
        expect(parsed!.slideCount).toBe(slides);
      }),
      { numRuns: 200 },
    );
  });

  it('for any safe topic with --at, the scheduleAt date is preserved', () => {
    fc.assert(
      fc.property(chatIdArb, safeTopicArb, futureDateArb, (chatId, topic, dateStr) => {
        const commandStr = `/schedule ${topic} --at ${dateStr}`;
        const parsed = service.parseCommand(chatId, commandStr, '/schedule');

        expect(parsed).not.toBeNull();
        expect(parsed!.topic).toBe(topic);
        expect(parsed!.scheduleAt).toEqual(new Date(dateStr));
      }),
      { numRuns: 200 },
    );
  });

  it('--carousel flag always sets postType to carousel', () => {
    fc.assert(
      fc.property(chatIdArb, safeTopicArb, (chatId, topic) => {
        const commandStr = `/post ${topic} --carousel`;
        const parsed = service.parseCommand(chatId, commandStr, '/post');

        expect(parsed).not.toBeNull();
        expect(parsed!.postType).toBe('carousel');
      }),
      { numRuns: 200 },
    );
  });

  it('absence of --carousel always defaults postType to auto', () => {
    fc.assert(
      fc.property(chatIdArb, safeTopicArb, (chatId, topic) => {
        const commandStr = `/post ${topic}`;
        const parsed = service.parseCommand(chatId, commandStr, '/post');

        expect(parsed).not.toBeNull();
        expect(parsed!.postType).toBe('auto');
      }),
      { numRuns: 200 },
    );
  });
});


// ============================================================
// Property 15: Per-User Rate Limiting — max 10/hour
// For any user, the Telegram_Bot_Module accepts at most 10 post
// requests per hour. The 11th request is always rejected.
// **Validates: Requirement 12.5**
// ============================================================

describe('Property 15: Per-User Rate Limiting — max 10/hour', () => {
  function freshService(): TelegramBotService {
    return createService();
  }

  it('for any user, exactly 10 requests are accepted and the 11th is rejected', () => {
    fc.assert(
      fc.property(userIdArb, (userId) => {
        const service = freshService();
        const checkRateLimit = (service as any).checkRateLimit.bind(service);

        // First 10 should all be accepted
        for (let i = 0; i < RATE_LIMIT.MAX_REQUESTS_PER_HOUR; i++) {
          expect(checkRateLimit(userId)).toBe(true);
        }

        // 11th should be rejected
        expect(checkRateLimit(userId)).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it('for any two distinct users, rate limits are independent', () => {
    fc.assert(
      fc.property(
        userIdArb,
        userIdArb,
        (user1, user2) => {
          // Skip if same user generated
          if (user1 === user2) return;

          const service = freshService();
          const checkRateLimit = (service as any).checkRateLimit.bind(service);

          // Exhaust user1's limit
          for (let i = 0; i < RATE_LIMIT.MAX_REQUESTS_PER_HOUR; i++) {
            checkRateLimit(user1);
          }
          expect(checkRateLimit(user1)).toBe(false);

          // user2 should still have full quota
          expect(checkRateLimit(user2)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('after the rate limit window expires, the user can make requests again', () => {
    fc.assert(
      fc.property(userIdArb, (userId) => {
        const service = freshService();
        const checkRateLimit = (service as any).checkRateLimit.bind(service);
        const rateLimitMap = (service as any).rateLimitMap as Map<
          string,
          { count: number; resetAt: number }
        >;

        // Exhaust the limit
        for (let i = 0; i < RATE_LIMIT.MAX_REQUESTS_PER_HOUR; i++) {
          checkRateLimit(userId);
        }
        expect(checkRateLimit(userId)).toBe(false);

        // Simulate window expiry
        const entry = rateLimitMap.get(userId)!;
        entry.resetAt = Date.now() - 1;

        // Should be accepted again
        expect(checkRateLimit(userId)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('for any number of requests N <= 10, all N are accepted', () => {
    fc.assert(
      fc.property(
        userIdArb,
        fc.integer({ min: 1, max: RATE_LIMIT.MAX_REQUESTS_PER_HOUR }),
        (userId, n) => {
          const service = freshService();
          const checkRateLimit = (service as any).checkRateLimit.bind(service);

          for (let i = 0; i < n; i++) {
            expect(checkRateLimit(userId)).toBe(true);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
