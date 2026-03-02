import { ConfigService } from '@nestjs/config';
import { TokenEncryptionService } from './token-encryption.service';

describe('TokenEncryptionService — Unit Tests', () => {
  function createService(key?: string): TokenEncryptionService {
    const mockConfigService = {
      get: jest.fn().mockReturnValue(key),
    } as unknown as ConfigService;
    return new TokenEncryptionService(mockConfigService);
  }

  describe('constructor — missing key', () => {
    it('should throw when TOKEN_ENCRYPTION_KEY is not set', () => {
      expect(() => createService(undefined)).toThrow(
        'TOKEN_ENCRYPTION_KEY environment variable is required',
      );
    });

    it('should throw when TOKEN_ENCRYPTION_KEY is empty string', () => {
      expect(() => createService('')).toThrow(
        'TOKEN_ENCRYPTION_KEY environment variable is required',
      );
    });
  });

  describe('constructor — valid keys', () => {
    it('should accept a 64-char hex key (32 bytes)', () => {
      const hexKey = 'a'.repeat(64);
      expect(() => createService(hexKey)).not.toThrow();
    });

    it('should accept a non-hex key (derived via SHA-256)', () => {
      expect(() => createService('my-secret-passphrase')).not.toThrow();
    });
  });

  describe('decrypt — corrupted ciphertext', () => {
    let service: TokenEncryptionService;

    beforeEach(() => {
      service = createService('test-encryption-key-for-unit-tests');
    });

    it('should throw on invalid format (missing parts)', () => {
      expect(() => service.decrypt('only-one-part')).toThrow(
        'Invalid encrypted token format',
      );
    });

    it('should throw on invalid format (too many parts)', () => {
      expect(() => service.decrypt('a:b:c:d')).toThrow(
        'Invalid encrypted token format',
      );
    });

    it('should throw on corrupted auth tag', () => {
      const encrypted = service.encrypt('test-token');
      const parts = encrypted.split(':');
      parts[1] = 'ff'.repeat(16); // corrupt the auth tag
      expect(() => service.decrypt(parts.join(':'))).toThrow();
    });

    it('should throw on corrupted ciphertext', () => {
      const encrypted = service.encrypt('test-token');
      const parts = encrypted.split(':');
      parts[2] = 'deadbeef'.repeat(4); // corrupt the ciphertext
      expect(() => service.decrypt(parts.join(':'))).toThrow();
    });

    it('should throw on corrupted IV', () => {
      const encrypted = service.encrypt('test-token');
      const parts = encrypted.split(':');
      parts[0] = 'ff'.repeat(12); // corrupt the IV
      expect(() => service.decrypt(parts.join(':'))).toThrow();
    });
  });

  describe('encrypt/decrypt — basic round-trip', () => {
    let service: TokenEncryptionService;

    beforeEach(() => {
      service = createService('test-encryption-key-for-unit-tests');
    });

    it('should encrypt and decrypt a simple token', () => {
      const token = 'EAABsbCS1iZAIBO...long-lived-token';
      const encrypted = service.encrypt(token);
      const decrypted = service.decrypt(encrypted);
      expect(decrypted).toBe(token);
    });

    it('should produce output in iv:authTag:ciphertext format', () => {
      const encrypted = service.encrypt('test');
      const parts = encrypted.split(':');
      expect(parts).toHaveLength(3);
      // IV is 12 bytes = 24 hex chars
      expect(parts[0]).toMatch(/^[0-9a-f]{24}$/);
      // Auth tag is 16 bytes = 32 hex chars
      expect(parts[1]).toMatch(/^[0-9a-f]{32}$/);
      // Ciphertext is hex
      expect(parts[2]).toMatch(/^[0-9a-f]+$/);
    });
  });
});
