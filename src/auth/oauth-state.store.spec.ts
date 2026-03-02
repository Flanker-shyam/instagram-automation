import { OAuthStateStore } from './oauth-state.store';

describe('OAuthStateStore', () => {
  let store: OAuthStateStore;

  beforeEach(() => {
    jest.useFakeTimers();
    store = new OAuthStateStore();
  });

  afterEach(() => {
    store.onModuleDestroy();
    jest.useRealTimers();
  });

  describe('generate', () => {
    it('should return a hex string', () => {
      const state = store.generate('chat-1');
      expect(state).toMatch(/^[0-9a-f]{64}$/);
    });

    it('should return unique states for the same chatId', () => {
      const s1 = store.generate('chat-1');
      const s2 = store.generate('chat-1');
      expect(s1).not.toBe(s2);
    });
  });

  describe('validate', () => {
    it('should return chatId for a valid state', () => {
      const state = store.generate('chat-42');
      expect(store.validate(state)).toBe('chat-42');
    });

    it('should return null for an unknown state', () => {
      expect(store.validate('nonexistent')).toBeNull();
    });

    it('should consume the state (single-use)', () => {
      const state = store.generate('chat-1');
      expect(store.validate(state)).toBe('chat-1');
      expect(store.validate(state)).toBeNull();
    });

    it('should return null for an expired state', () => {
      const state = store.generate('chat-1');
      // Advance time past the 10-minute TTL
      jest.advanceTimersByTime(10 * 60 * 1000 + 1);
      expect(store.validate(state)).toBeNull();
    });

    it('should still work just before expiry', () => {
      const state = store.generate('chat-1');
      jest.advanceTimersByTime(10 * 60 * 1000 - 1);
      expect(store.validate(state)).toBe('chat-1');
    });
  });

  describe('cleanup', () => {
    it('should remove expired entries', () => {
      store.generate('chat-1');
      const fresh = store.generate('chat-2');

      // Expire the first entry
      jest.advanceTimersByTime(10 * 60 * 1000 + 1);

      // Generate a fresh one after advancing time
      const fresh2 = store.generate('chat-3');

      store.cleanup();

      // The expired ones should be gone, fresh2 should remain
      expect(store.validate(fresh2)).toBe('chat-3');
    });

    it('should be called periodically via the interval', () => {
      const cleanupSpy = jest.spyOn(store, 'cleanup');
      jest.advanceTimersByTime(60 * 1000);
      expect(cleanupSpy).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(60 * 1000);
      expect(cleanupSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('onModuleDestroy', () => {
    it('should clear the cleanup interval', () => {
      const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
      store.onModuleDestroy();
      expect(clearIntervalSpy).toHaveBeenCalled();
    });
  });
});
