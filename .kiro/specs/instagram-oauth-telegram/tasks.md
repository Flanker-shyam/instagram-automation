# Tasks

## 1. Token Encryption Service
- [x] 1.1 Create `src/auth/token-encryption.service.ts` with AES-256-GCM encrypt/decrypt methods using `TOKEN_ENCRYPTION_KEY` env var
- [x] 1.2 Create `src/auth/token-encryption.property.spec.ts` with round-trip property test (Property 1: encrypt then decrypt returns original, encrypted output does not contain plaintext)
- [x] 1.3 Create `src/auth/token-encryption.service.spec.ts` with unit tests for error cases (missing key, corrupted ciphertext, invalid format)

## 2. OAuth State Store
- [x] 2.1 Create `src/auth/oauth-state.store.ts` with in-memory Map, `generate(chatId)`, `validate(state)`, and `cleanup()` methods with 10-minute TTL
- [x] 2.2 Create `src/auth/oauth-state.store.property.spec.ts` with property tests (Property 2: round-trip + single-use + TTL expiry; Property 3: invalid state rejection)
- [x] 2.3 Create `src/auth/oauth-state.store.spec.ts` with unit tests for cleanup interval and edge cases

## 3. UserAccount Entity and Repository
- [x] 3.1 Create `src/common/entities/user-account.entity.ts` with TypeORM entity (telegramId, encryptedAccessToken, instagramBusinessAccountId, facebookPageId, tokenIssuedAt, consecutiveRefreshFailures, timestamps)
- [x] 3.2 Create `src/database/user-account.repository.ts` with `findByTelegramId`, `upsert`, `remove`, and `findTokensExpiringSoon` methods
- [x] 3.3 Register `UserAccount` entity in `src/database/database.module.ts` and export `UserAccountRepository`
- [x] 3.4 Create `src/database/user-account.repository.spec.ts` with unit tests for CRUD operations and expiry query

## 4. Facebook Graph Service
- [x] 4.1 Create `src/auth/facebook-graph.service.ts` with `exchangeCodeForToken`, `exchangeLongLivedToken`, `discoverInstagramAccount`, and `refreshLongLivedToken` methods
- [x] 4.2 Create `src/auth/facebook-graph.service.spec.ts` with unit tests for each method (mocked HTTP), including error handling and multi-page discovery (Property 8: first match selection)

## 5. OAuth Controller
- [x] 5.1 Create `src/auth/oauth.controller.ts` with GET `/auth/instagram/callback` endpoint that validates state, exchanges tokens, discovers IG account, upserts credentials, sends Telegram confirmation, and returns HTML response
- [x] 5.2 Create `src/auth/oauth.controller.spec.ts` with unit tests for happy path, invalid state (Property 3 → 400), token exchange failure (Property 7 → 400), no IG account found (edge case), and success HTML response (Property 6)
- [x] 5.3 Add startup guard: if `FACEBOOK_APP_ID` or `FACEBOOK_APP_SECRET` missing, log error and disable OAuth endpoints

## 6. Auth Module
- [x] 6.1 Create `src/auth/auth.module.ts` registering OAuthController, OAuthStateStore, FacebookGraphService, TokenEncryptionService, and importing DatabaseModule and TelegramModule

## 7. Telegram Bot — New Commands
- [x] 7.1 Add `/connect` command handler to `TelegramBotService`: generate state, build OAuth URL with correct permissions (instagram_basic, instagram_content_publish, pages_show_list), reply with inline keyboard; if already connected, offer reconnect (Properties 4, 5)
- [x] 7.2 Add `/disconnect` command handler: remove UserAccount record, confirm to user; if not connected, inform user (Property 16)
- [x] 7.3 Add `/status_ig` command handler: look up UserAccount, reply with IG account ID and days remaining until token expiry; if not connected, suggest /connect (Property 17)
- [x] 7.4 Update `/start` command to include `/connect`, `/disconnect`, and `/status_ig` in the help text
- [x] 7.5 Update `src/telegram/telegram-bot.service.spec.ts` with unit tests for new commands (connected, not connected, already connected scenarios)

## 8. Multi-User Instagram Publishing
- [x] 8.1 Modify `InstagramPublisherService.publishSingle` and `publishCarousel` to accept `chatId` parameter and look up per-user credentials from `UserAccountRepository` (Property 10)
- [x] 8.2 Add error handling: return descriptive error when no UserAccount exists for chatId (Property 11)
- [x] 8.3 Update `PostGenerationProcessor` to pass `chatId` from the job data to publisher methods
- [x] 8.4 Update `src/instagram/instagram-publisher.service.spec.ts` with tests for per-user credential lookup and missing account error

## 9. Token Refresh Service
- [x] 9.1 Create `src/auth/token-refresh.service.ts` with `@Cron(EVERY_DAY_AT_3AM)` that queries expiring tokens, refreshes them, updates DB, and handles failures (Properties 12, 13, 14, 15)
- [x] 9.2 Create `src/auth/token-refresh.property.spec.ts` with property tests for expiry identification logic (Property 12) and state transitions on success/failure (Properties 13, 14)
- [x] 9.3 Create `src/auth/token-refresh.service.spec.ts` with unit tests for 3-failure notification threshold (Property 15), successful refresh flow, and error logging

## 10. Configuration and Environment
- [x] 10.1 Add `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `TOKEN_ENCRYPTION_KEY`, and `OAUTH_CALLBACK_URL` to `.env.example` with placeholder values
- [x] 10.2 Register `ScheduleModule.forRoot()` in `AppModule` if not already present
- [x] 10.3 Register `AuthModule` in `AppModule`
