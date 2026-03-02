# Design Document: Instagram OAuth via Telegram

## Overview

This design adds a complete Facebook/Instagram OAuth flow triggered from the Telegram bot, enabling non-developer users to connect their Instagram Business accounts. The system introduces an HTTP callback controller, per-user encrypted credential storage, multi-user publishing, and automated token lifecycle management.

The flow: User sends `/connect` → bot replies with OAuth URL → user authorizes on Facebook → Facebook redirects to our callback → we exchange codes for tokens → discover IG Business Account → store encrypted credentials → user publishes via their own account.

Key design decisions:
- **In-memory state store with TTL** for OAuth CSRF state (no Redis dependency for this; the state is short-lived and single-instance is sufficient for the expected scale).
- **AES-256-GCM encryption** for tokens at rest, with key from env var.
- **Adapter pattern** on `InstagramPublisherService` — add a `userId` parameter to publish methods rather than creating a separate service, keeping the change surface minimal.
- **NestJS `@Cron` decorator** for daily token refresh instead of a raw `setInterval`, aligning with NestJS scheduling best practices.

## Architecture

```mermaid
sequenceDiagram
    participant U as Telegram User
    participant TB as TelegramBotService
    participant SS as StateStore (in-memory)
    participant OC as OAuthController
    participant FB as Facebook Graph API
    participant DB as SQLite (UserAccount)
    participant IP as InstagramPublisherService

    U->>TB: /connect
    TB->>SS: store(state → chatId, TTL=10min)
    TB->>U: Inline keyboard with OAuth URL

    U->>FB: Authorize (browser)
    FB->>OC: GET /auth/instagram/callback?code=X&state=Y
    OC->>SS: validate & consume state → chatId
    OC->>FB: Exchange code → short-lived token
    OC->>FB: Exchange short → long-lived token
    OC->>FB: GET /me/accounts → Page IDs
    OC->>FB: GET /{pageId}?fields=instagram_business_account
    OC->>DB: Upsert UserAccount (encrypted token)
    OC->>TB: Send confirmation to chatId
    OC->>U: HTML success page

    U->>TB: /post <topic>
    TB->>IP: createPost(command)
    IP->>DB: Lookup UserAccount by chatId
    IP->>FB: Publish using per-user token
```

### Module Dependency Graph

```mermaid
graph TD
    A[AppModule] --> B[TelegramModule]
    A --> C[AuthModule]
    A --> D[DatabaseModule]
    A --> E[InstagramModule]
    A --> F[ScheduleModule]

    C --> D
    C --> B
    E --> D
    F --> D
    F --> E

    B -.->|uses| C
```

The new `AuthModule` encapsulates the OAuth controller, state store, and token exchange logic. It depends on `DatabaseModule` for credential persistence and `TelegramModule` for sending confirmation messages.

## Components and Interfaces

### 1. OAuthController (`src/auth/oauth.controller.ts`)

NestJS HTTP controller handling the Facebook OAuth callback.

```typescript
@Controller('auth/instagram')
export class OAuthController {
  @Get('callback')
  async handleCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Res() res: Response,
  ): Promise<void>;
}
```

Responsibilities:
- Validate state parameter against the store
- Exchange auth code → short-lived token → long-lived token
- Discover Instagram Business Account via `/me/accounts`
- Upsert `UserAccount` entity
- Send Telegram confirmation message
- Return HTML success/error page

### 2. OAuthStateStore (`src/auth/oauth-state.store.ts`)

In-memory store mapping state strings to Telegram chat IDs with TTL.

```typescript
export class OAuthStateStore {
  generate(chatId: string): string;        // Returns random state string
  validate(state: string): string | null;  // Returns chatId or null, consumes entry
  cleanup(): void;                         // Remove expired entries
}
```

Implementation: `Map<string, { chatId: string; expiresAt: number }>` with a periodic cleanup interval. `validate()` is single-use — it deletes the entry after successful lookup to prevent replay.

### 3. FacebookGraphService (`src/auth/facebook-graph.service.ts`)

Encapsulates all Facebook Graph API HTTP calls for the OAuth flow.

```typescript
export class FacebookGraphService {
  exchangeCodeForToken(code: string): Promise<string>;           // Returns short-lived token
  exchangeLongLivedToken(shortToken: string): Promise<string>;   // Returns long-lived token
  discoverInstagramAccount(longToken: string): Promise<{
    igAccountId: string;
    pageId: string;
  }>;
  refreshLongLivedToken(currentToken: string): Promise<string>;  // Returns new long-lived token
}
```

This service is extracted from the controller to keep the controller thin and make the Graph API calls independently testable/mockable.

### 4. UserAccountRepository (`src/database/user-account.repository.ts`)

TypeORM repository for the `UserAccount` entity.

```typescript
export class UserAccountRepository {
  findByTelegramId(telegramId: string): Promise<UserAccount | null>;
  upsert(data: Partial<UserAccount>): Promise<UserAccount>;
  remove(telegramId: string): Promise<boolean>;
  findTokensExpiringSoon(withinDays: number): Promise<UserAccount[]>;
}
```

### 5. TokenEncryptionService (`src/auth/token-encryption.service.ts`)

Handles AES-256-GCM encryption/decryption of access tokens.

```typescript
export class TokenEncryptionService {
  encrypt(plaintext: string): string;   // Returns "iv:authTag:ciphertext" (hex-encoded)
  decrypt(encrypted: string): string;   // Parses and decrypts
}
```

The encryption key is derived from `TOKEN_ENCRYPTION_KEY` env var using PBKDF2 (or used directly if 32 bytes). Each encryption generates a random IV.

### 6. TokenRefreshService (`src/auth/token-refresh.service.ts`)

Scheduled service that refreshes expiring tokens daily.

```typescript
export class TokenRefreshService {
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async refreshExpiringTokens(): Promise<void>;
}
```

Queries `UserAccountRepository.findTokensExpiringSoon(7)`, calls `FacebookGraphService.refreshLongLivedToken()` for each, updates the DB. Tracks consecutive failures per user and notifies via Telegram after 3 failures.

### 7. Updated TelegramBotService

New command handlers added to the existing service:

```typescript
@Command('connect')
async onConnect(@Ctx() ctx: Context): Promise<void>;

@Command('disconnect')
async onDisconnect(@Ctx() ctx: Context): Promise<void>;

@Command('status_ig')
async onStatusIg(@Ctx() ctx: Context): Promise<void>;
```

### 8. Updated InstagramPublisherService

Modified to accept a `chatId` parameter and look up per-user credentials:

```typescript
async publishSingle(content: OptimizedContent, chatId: string): Promise<PublishResult>;
async publishCarousel(content: OptimizedContent, chatId: string): Promise<PublishResult>;
```

Internally calls `UserAccountRepository.findByTelegramId(chatId)` to get the decrypted token and account ID.


## Data Models

### UserAccount Entity (`src/common/entities/user-account.entity.ts`)

```typescript
@Entity('user_accounts')
export class UserAccount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  telegramId: string;                    // Telegram user/chat ID

  @Column({ type: 'text' })
  encryptedAccessToken: string;          // AES-256-GCM encrypted long-lived token

  @Column()
  instagramBusinessAccountId: string;    // IG Business Account ID

  @Column()
  facebookPageId: string;               // Facebook Page ID

  @Column({ type: 'datetime' })
  tokenIssuedAt: Date;                  // When the current token was issued

  @Column({ type: 'int', default: 0 })
  consecutiveRefreshFailures: number;   // Track failures for notification threshold

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
```

Token expiry is computed as `tokenIssuedAt + 60 days` (Facebook long-lived token lifetime). The `consecutiveRefreshFailures` counter resets to 0 on successful refresh and increments on failure; at 3, the user is notified.

### OAuthState (in-memory, not persisted)

```typescript
interface OAuthStateEntry {
  chatId: string;
  expiresAt: number;  // Unix timestamp, 10 minutes from creation
}

// Stored as Map<string, OAuthStateEntry> where key is the random state string
```

### Environment Variables (new)

| Variable | Required | Description |
|---|---|---|
| `FACEBOOK_APP_ID` | Yes (for OAuth) | Facebook App ID |
| `FACEBOOK_APP_SECRET` | Yes (for OAuth) | Facebook App Secret |
| `TOKEN_ENCRYPTION_KEY` | Yes (for OAuth) | 32-byte hex key for AES-256-GCM |
| `OAUTH_CALLBACK_URL` | Yes (for OAuth) | Full URL to `/auth/instagram/callback` |

If `FACEBOOK_APP_ID` or `FACEBOOK_APP_SECRET` are missing, the OAuth endpoints are disabled at startup with a logged warning, but the rest of the app continues to function.


## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Token encryption round-trip

*For any* random string representing an access token, encrypting it with `TokenEncryptionService.encrypt()` and then decrypting with `TokenEncryptionService.decrypt()` should produce the original string. Additionally, the encrypted output should not contain the plaintext token as a substring.

**Validates: Requirements 4.3**

### Property 2: OAuth state store round-trip with TTL

*For any* Telegram chat ID, generating a state via `OAuthStateStore.generate(chatId)` and immediately validating it via `OAuthStateStore.validate(state)` should return the original chat ID. After validation, a second call to `validate` with the same state should return null (single-use). After 10 minutes have elapsed, validating an unconsumed state should return null.

**Validates: Requirements 1.2, 1.3, 8.1, 8.2**

### Property 3: Invalid state rejection

*For any* random string that was never stored via `OAuthStateStore.generate()`, calling `OAuthStateStore.validate(state)` should return null.

**Validates: Requirements 2.4, 8.1**

### Property 4: OAuth URL construction

*For any* /connect invocation with a valid chat context, the generated Facebook OAuth dialog URL should contain the correct base URL (`https://www.facebook.com/v18.0/dialog/oauth`), include `client_id`, `redirect_uri`, `state`, and `scope` parameters, and the `scope` parameter should contain exactly `instagram_basic`, `instagram_content_publish`, and `pages_show_list`.

**Validates: Requirements 1.1, 8.4**

### Property 5: Already-connected user gets reconnect prompt

*For any* user who has an existing `UserAccount` record, sending `/connect` should produce a response that indicates an account is already connected and offers to reconnect, rather than directly generating a new OAuth URL.

**Validates: Requirements 1.4**

### Property 6: Full token exchange flow

*For any* valid authorization code and valid state, the OAuth callback should exchange the code for a short-lived token and then exchange the short-lived token for a long-lived token, resulting in a long-lived token being stored.

**Validates: Requirements 2.2, 2.3**

### Property 7: Token exchange failure returns 400

*For any* callback where the Facebook Graph API token exchange fails (throws an error), the OAuth controller should return an HTTP 400 response with a descriptive error message.

**Validates: Requirements 2.5**

### Property 8: Instagram Business Account discovery selects first match

*For any* list of Facebook Pages returned by `/me/accounts` where at least one page has a linked `instagram_business_account`, the discovery logic should return the Instagram Business Account ID and Page ID of the first page that has a linked account.

**Validates: Requirements 3.1, 3.2, 3.4**

### Property 9: Credential upsert on successful OAuth

*For any* successful OAuth flow completion, a `UserAccount` record should exist in the database for the corresponding Telegram user ID, containing the encrypted long-lived token, Instagram Business Account ID, Facebook Page ID, and a token issued timestamp. If a record already existed for that user, it should be updated (not duplicated).

**Validates: Requirements 4.2**

### Property 10: Publisher uses per-user credentials

*For any* publish request with a chat ID that has a corresponding `UserAccount`, the Instagram Publisher should use that user's decrypted access token and Instagram Business Account ID for Graph API calls, not environment variable values.

**Validates: Requirements 5.1, 5.3**

### Property 11: Publisher rejects unconnected users

*For any* publish request with a chat ID that has no corresponding `UserAccount`, the Instagram Publisher should return an error indicating the user must connect their account via `/connect`.

**Validates: Requirements 5.2**

### Property 12: Token refresh identifies expiring tokens correctly

*For any* set of `UserAccount` records with varying `tokenIssuedAt` dates, the token refresh service should correctly identify exactly those tokens where `tokenIssuedAt + 60 days - now <= 7 days` as needing refresh.

**Validates: Requirements 6.1**

### Property 13: Successful token refresh updates record

*For any* `UserAccount` whose token is refreshed successfully, the record should be updated with a new encrypted token, a new `tokenIssuedAt` timestamp, and `consecutiveRefreshFailures` reset to 0.

**Validates: Requirements 6.2, 6.3**

### Property 14: Failed token refresh increments failure counter

*For any* `UserAccount` whose token refresh fails, the `consecutiveRefreshFailures` counter should increment by 1, and the existing token should remain unchanged.

**Validates: Requirements 6.4**

### Property 15: Three consecutive failures triggers notification

*For any* `UserAccount` whose `consecutiveRefreshFailures` reaches 3, the system should send a Telegram notification to that user advising them to reconnect via `/connect`.

**Validates: Requirements 6.5**

### Property 16: Disconnect removes user record

*For any* user with an existing `UserAccount`, sending `/disconnect` should remove the record from the database. After removal, `findByTelegramId` for that user should return null.

**Validates: Requirements 7.1, 7.2**

### Property 17: Status command shows correct token expiry

*For any* user with an existing `UserAccount`, the `/status_ig` command should reply with the Instagram Business Account ID and the correct number of days remaining until token expiry (computed as `tokenIssuedAt + 60 days - now`).

**Validates: Requirements 9.1, 9.2**

## Error Handling

### OAuth Flow Errors

| Error Scenario | Handling |
|---|---|
| Invalid/expired state parameter | Return HTTP 400 with "Invalid or expired authorization state" message |
| Auth code exchange failure | Return HTTP 400 with error details from Facebook API |
| Short→Long token exchange failure | Return HTTP 400 with error details |
| No IG Business Account found | Return HTML error page with setup guidance |
| Facebook API rate limit | Return HTTP 503 with retry-after guidance |
| Missing `FACEBOOK_APP_ID`/`FACEBOOK_APP_SECRET` | Log error at startup, disable OAuth endpoints, return 503 if hit |

### Publishing Errors

| Error Scenario | Handling |
|---|---|
| No UserAccount for chatId | Return error: "No Instagram account connected. Use /connect to link your account." |
| Decryption failure (corrupted token) | Log error, notify user to reconnect, remove corrupted record |
| Expired token (API returns 190 error) | Attempt immediate refresh; if fails, notify user to reconnect |

### Token Refresh Errors

| Error Scenario | Handling |
|---|---|
| Single refresh failure | Increment `consecutiveRefreshFailures`, log warning, retry next day |
| 3 consecutive failures | Send Telegram notification to user, continue retrying |
| Encryption key changed | Decryption fails → treat as corrupted, notify user to reconnect |

### Telegram Command Errors

| Error Scenario | Handling |
|---|---|
| `/disconnect` without connected account | Reply: "No Instagram account is currently connected." |
| `/status_ig` without connected account | Reply: "No Instagram account connected. Use /connect to link your account." |
| `/connect` with already connected account | Reply with reconnect option |

## Testing Strategy

### Property-Based Testing

Library: **fast-check** (already available in the JS/TS ecosystem, integrates with Jest)

Each correctness property from the design will be implemented as a property-based test with a minimum of 100 iterations. Tests will be tagged with comments referencing the design property.

Tag format: `Feature: instagram-oauth-telegram, Property {N}: {title}`

Property tests focus on:
- Token encryption round-trip (Property 1)
- OAuth state store behavior: round-trip, single-use, TTL expiry, invalid rejection (Properties 2, 3)
- OAuth URL construction and permission scoping (Property 4)
- Account discovery selection logic (Property 8)
- Token expiry identification logic (Property 12)
- Token refresh state transitions (Properties 13, 14)
- Status command expiry calculation (Property 17)

### Unit Testing

Unit tests cover specific examples, integration points, and edge cases:

- OAuth callback endpoint routing (Requirement 2.1)
- Entity schema validation (Requirement 4.1)
- HTTPS enforcement on Graph API URLs (Requirement 8.3)
- Missing env var startup behavior (Requirement 8.5)
- No IG Business Account found error page (Requirement 3.3)
- Disconnect without connected account (Requirement 7.3)
- Status without connected account (Requirement 9.3)
- Already-connected user /connect flow (Requirement 1.4)
- Confirmation message sent after credential storage (Requirement 4.4)
- Full OAuth callback happy path (integration)
- Publisher credential lookup and API call wiring (Properties 10, 11)
- Token refresh notification at 3 failures (Property 15)
- Disconnect removes record (Property 16)

### Test File Organization

```
src/auth/oauth.controller.spec.ts          — Unit tests for callback endpoint
src/auth/oauth-state.store.spec.ts         — Unit tests for state store
src/auth/oauth-state.store.property.spec.ts — Property tests for state store (Properties 2, 3)
src/auth/token-encryption.service.spec.ts  — Unit tests for encryption
src/auth/token-encryption.property.spec.ts — Property tests for encryption (Property 1)
src/auth/facebook-graph.service.spec.ts    — Unit tests for Graph API calls
src/auth/token-refresh.service.spec.ts     — Unit tests for refresh service
src/auth/token-refresh.property.spec.ts    — Property tests for refresh logic (Properties 12, 13, 14)
src/instagram/instagram-publisher.service.spec.ts — Updated with multi-user tests
src/telegram/telegram-bot.service.spec.ts  — Updated with new command tests
```

### Test Configuration

- Property tests: minimum 100 iterations via `fc.assert(fc.property(...), { numRuns: 100 })`
- Mocking: Facebook Graph API calls mocked in all tests; no real HTTP calls
- Database: In-memory SQLite for integration tests
- Time: Use Jest fake timers for TTL and token expiry tests
