import { Injectable, OnModuleDestroy, Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';

interface OAuthStateEntry {
  chatId: string;
  expiresAt: number;
}

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CLEANUP_INTERVAL_MS = 60 * 1000; // 1 minute

@Injectable()
export class OAuthStateStore implements OnModuleDestroy {
  private readonly logger = new Logger(OAuthStateStore.name);
  private readonly store = new Map<string, OAuthStateEntry>();
  private readonly cleanupTimer: NodeJS.Timeout;

  constructor() {
    this.cleanupTimer = setInterval(() => this.cleanup(), CLEANUP_INTERVAL_MS);
  }

  /**
   * Generate a random state string and store the mapping to the given chatId.
   * Returns the state string to include in the OAuth URL.
   */
  generate(chatId: string): string {
    const state = randomBytes(32).toString('hex');
    this.store.set(state, {
      chatId,
      expiresAt: Date.now() + STATE_TTL_MS,
    });
    return state;
  }

  /**
   * Validate and consume a state string.
   * Returns the associated chatId if valid and not expired, or null otherwise.
   * The entry is deleted after a successful lookup to prevent replay.
   */
  validate(state: string): string | null {
    const entry = this.store.get(state);
    if (!entry) {
      return null;
    }

    // Always delete — consumed regardless of expiry
    this.store.delete(state);

    if (Date.now() > entry.expiresAt) {
      return null;
    }

    return entry.chatId;
  }

  /**
   * Remove all expired entries from the store.
   */
  cleanup(): void {
    const now = Date.now();
    let removed = 0;
    for (const [state, entry] of this.store) {
      if (now > entry.expiresAt) {
        this.store.delete(state);
        removed++;
      }
    }
    if (removed > 0) {
      this.logger.debug(`Cleaned up ${removed} expired OAuth state(s)`);
    }
  }

  onModuleDestroy(): void {
    clearInterval(this.cleanupTimer);
  }
}
