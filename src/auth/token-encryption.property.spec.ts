/**
 * Feature: instagram-oauth-telegram, Property 1: Token encryption round-trip
 * **Validates: Requirements 4.3**
 *
 * For any random string representing an access token, encrypting it with
 * TokenEncryptionService.encrypt() and then decrypting with decrypt()
 * should produce the original string. Additionally, the encrypted output
 * should not contain the plaintext token as a substring.
 */
import * as fc from 'fast-check';
import { ConfigService } from '@nestjs/config';
import { TokenEncryptionService } from './token-encryption.service';

describe('TokenEncryptionService — Property Tests', () => {
  let service: TokenEncryptionService;

  beforeAll(() => {
    const mockConfigService = {
      get: jest.fn().mockReturnValue('a]b'.repeat(10) + 'ab'), // non-hex key, will be SHA-256 derived
    } as unknown as ConfigService;
    service = new TokenEncryptionService(mockConfigService);
  });

  it('Property 1a: encrypt then decrypt returns the original plaintext', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 500 }), (plaintext) => {
        const encrypted = service.encrypt(plaintext);
        const decrypted = service.decrypt(encrypted);
        return decrypted === plaintext;
      }),
      { numRuns: 100 },
    );
  });

  it('Property 1b: encrypted output does not contain the plaintext as a substring', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 4, maxLength: 500 }),
        (plaintext) => {
          const encrypted = service.encrypt(plaintext);
          // The encrypted output is hex-encoded "iv:authTag:ciphertext"
          // It should not contain the raw plaintext
          return !encrypted.includes(plaintext);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('Property 1c: each encryption produces a unique ciphertext (random IV)', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 200 }), (plaintext) => {
        const enc1 = service.encrypt(plaintext);
        const enc2 = service.encrypt(plaintext);
        return enc1 !== enc2;
      }),
      { numRuns: 100 },
    );
  });
});
