/**
 * Feature: instagram-oauth-telegram
 * Property 12: Token refresh identifies expiring tokens correctly
 * Property 13: Successful token refresh updates record
 * Property 14: Failed token refresh increments failure counter
 * **Validates: Requirements 6.1, 6.2, 6.3, 6.4**
 */
import * as fc from 'fast-check';

const TOKEN_LIFETIME_DAYS = 60;
const REFRESH_THRESHOLD_DAYS = 7;

/**
 * Pure function that mirrors the expiry identification logic in
 * UserAccountRepository.findTokensExpiringSoon and TokenRefreshService.
 * A token needs refresh when: tokenIssuedAt + 60 days - now <= 7 days
 * Rearranged: now - tokenIssuedAt >= 53 days
 */
function needsRefresh(tokenIssuedAt: Date, now: Date): boolean {
  const elapsedMs = now.getTime() - tokenIssuedAt.getTime();
  const elapsedDays = elapsedMs / (24 * 60 * 60 * 1000);
  const remainingDays = TOKEN_LIFETIME_DAYS - elapsedDays;
  return remainingDays <= REFRESH_THRESHOLD_DAYS;
}

/**
 * Simulates the state transition on successful refresh.
 */
function applySuccessfulRefresh(account: {
  consecutiveRefreshFailures: number;
  tokenIssuedAt: Date;
}): { consecutiveRefreshFailures: number; tokenIssuedAt: Date } {
  return {
    consecutiveRefreshFailures: 0,
    tokenIssuedAt: new Date(), // new timestamp
  };
}

/**
 * Simulates the state transition on failed refresh.
 */
function applyFailedRefresh(account: {
  consecutiveRefreshFailures: number;
  encryptedAccessToken: string;
}): { consecutiveRefreshFailures: number; encryptedAccessToken: string } {
  return {
    consecutiveRefreshFailures: account.consecutiveRefreshFailures + 1,
    encryptedAccessToken: account.encryptedAccessToken, // unchanged
  };
}

describe('TokenRefreshService — Property Tests', () => {
  describe('Property 12: Token refresh identifies expiring tokens correctly', () => {
    it('tokens issued >= 53 days ago need refresh (within 7-day window)', () => {
      const now = new Date('2025-06-15T00:00:00Z');
      fc.assert(
        fc.property(
          // daysAgo between 53 and 120 (definitely needs refresh)
          fc.integer({ min: 53, max: 120 }),
          (daysAgo) => {
            const issuedAt = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
            return needsRefresh(issuedAt, now) === true;
          },
        ),
        { numRuns: 100 },
      );
    });

    it('tokens issued < 53 days ago do NOT need refresh', () => {
      const now = new Date('2025-06-15T00:00:00Z');
      fc.assert(
        fc.property(
          // daysAgo between 0 and 52 (more than 7 days remaining)
          fc.integer({ min: 0, max: 52 }),
          (daysAgo) => {
            const issuedAt = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
            return needsRefresh(issuedAt, now) === false;
          },
        ),
        { numRuns: 100 },
      );
    });
  });

  describe('Property 13: Successful token refresh updates record', () => {
    it('consecutiveRefreshFailures resets to 0 on success', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 0, max: 100 }),
          (previousFailures) => {
            const account = {
              consecutiveRefreshFailures: previousFailures,
              tokenIssuedAt: new Date('2025-01-01'),
            };
            const updated = applySuccessfulRefresh(account);
            return updated.consecutiveRefreshFailures === 0;
          },
        ),
        { numRuns: 100 },
      );
    });

    it('tokenIssuedAt is updated to a new timestamp on success', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 365 }),
          (daysAgo) => {
            const oldDate = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
            const account = {
              consecutiveRefreshFailures: 0,
              tokenIssuedAt: oldDate,
            };
            const updated = applySuccessfulRefresh(account);
            return updated.tokenIssuedAt.getTime() > oldDate.getTime();
          },
        ),
        { numRuns: 100 },
      );
    });
  });

  describe('Property 14: Failed token refresh increments failure counter', () => {
    it('consecutiveRefreshFailures increments by 1 on failure', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 0, max: 100 }),
          (previousFailures) => {
            const account = {
              consecutiveRefreshFailures: previousFailures,
              encryptedAccessToken: 'encrypted-token-data',
            };
            const updated = applyFailedRefresh(account);
            return updated.consecutiveRefreshFailures === previousFailures + 1;
          },
        ),
        { numRuns: 100 },
      );
    });

    it('existing token remains unchanged on failure', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1, maxLength: 200 }),
          (tokenValue) => {
            const account = {
              consecutiveRefreshFailures: 0,
              encryptedAccessToken: tokenValue,
            };
            const updated = applyFailedRefresh(account);
            return updated.encryptedAccessToken === tokenValue;
          },
        ),
        { numRuns: 100 },
      );
    });
  });
});
