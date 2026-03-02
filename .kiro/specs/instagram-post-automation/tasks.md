# Implementation Tasks

## Task 1: Project Setup and Shared Types

- [x] 1. Project setup and shared types
  - [x] 1.1 Install dependencies: `nestjs-telegraf`, `@nestjs/bull`, `openai`, `axios`, `sharp`, `@nestjs/config`, `@nestjs/typeorm`, `typeorm`, `sqlite3`, `ioredis`, `uuid`, `fast-check` (dev)
  - [x] 1.2 Create `src/common/types/post-command.ts` — define `PostCommand`, `PostResult`, `PostStatus` interfaces
  - [x] 1.3 Create `src/common/types/content.ts` — define `ContentPlan`, `CaptionResult`, `ImageResult`, `CarouselPlan`, `CarouselSlide`, `ContentStyle`, `OptimizedContent`, `HashtagSet` interfaces
  - [x] 1.4 Create `src/common/types/publish.ts` — define `PublishResult`, `MediaStatus` types
  - [x] 1.5 Create `src/common/types/config.ts` — define `AIProviderConfig`, `ProviderEntry`, `InstagramConfig` interfaces
  - [x] 1.6 Create `src/common/entities/post-record.entity.ts` — define `PostRecord` TypeORM entity with all fields and validation rules (topic max 500 chars, caption max 2200, hashtags max 30, etc.)
  - [x] 1.7 Create `src/common/constants.ts` — define status enum, Instagram limits, retry config constants
  - **Validates:** Requirements 7.1–7.6

## Task 2: Provider Abstraction Layer

- [-] 2. Provider abstraction layer (ITextProvider, IImageProvider, ITemplateProvider, Registry, Factory)
  - [x] 2.1 Create `src/providers/interfaces/text-provider.interface.ts` — define `ITextProvider` with `generateCaption()`, `generateHashtags()`, `analyzeTopicComplexity()`
  - [x] 2.2 Create `src/providers/interfaces/image-provider.interface.ts` — define `IImageProvider` with `generateImage()`, `generateBatch()`, `supportsStyle()`
  - [x] 2.3 Create `src/providers/interfaces/template-provider.interface.ts` — define `ITemplateProvider` with `renderTemplate()`, `listTemplates()`
  - [x] 2.4 Create `src/providers/provider-registry.ts` — implement `ProviderRegistry` singleton with `register*()` and `get*()` methods for each provider kind
  - [x] 2.5 Create `src/providers/provider-factory.ts` — implement `ProviderFactory` that resolves active provider from `AIProviderConfig` defaults, throws descriptive error if provider missing/disabled
  - [x] 2.6 Create `src/providers/providers.module.ts` — NestJS module that loads config, instantiates registry, registers all enabled providers, exports `ProviderFactory`
  - [x] 2.7 Unit test: `ProviderRegistry` register/get/list, missing provider throws
  - [x] 2.8 Unit test: `ProviderFactory` resolves correct default, fails on missing/disabled provider
  - [x] 2.9 Property test (fast-check): Provider Substitutability — for any two providers of the same kind, swapping default produces valid output (Property 16)
  - [x] 2.10 Property test (fast-check): Registry Completeness — config referencing unregistered provider fails at startup (Property 17)
  - **Validates:** Requirement 14.1–14.6, Properties 16, 17

## Task 3: Concrete Provider Implementations

- [x] 3. Concrete provider implementations
  - [x] 3.1 Create `src/providers/text/openai-text.provider.ts` — implement `ITextProvider` using OpenAI GPT-4o (`openai` SDK)
  - [x] 3.2 Create `src/providers/image/dalle-image.provider.ts` — implement `IImageProvider` using DALL·E 3 (`openai` SDK)
  - [x] 3.3 Create `src/providers/image/stability-image.provider.ts` — implement `IImageProvider` using Stability AI (axios HTTP)
  - [x] 3.4 Create `src/providers/template/openclaw-template.provider.ts` — implement `ITemplateProvider` using OpenClaw API (axios HTTP)
  - [x] 3.5 Unit test each provider with mocked HTTP/SDK responses
  - **Validates:** Requirement 14.2, 14.5

## Task 4: Database and Configuration Module

- [x] 4. Database and configuration module
  - [x] 4.1 Create `src/database/database.module.ts` — TypeORM module with SQLite connection, register `PostRecord` entity
  - [x] 4.2 Create `src/database/post-record.repository.ts` — repository with `create()`, `findById()`, `updateStatus()`, `updateResult()` methods
  - [x] 4.3 Create `src/config/app-config.module.ts` — `@nestjs/config` module loading env vars for Telegram token, Instagram config, AI provider config, Redis URL
  - [x] 4.4 Create `.env.example` with all required environment variables documented
  - [x] 4.5 Unit test: PostRecord repository CRUD operations
  - **Validates:** Requirements 7.7, 12.1

## Task 5: Content Strategy Engine

- [x] 5. Content strategy engine
  - [x] 5.1 Create `src/content-strategy/content-strategy.service.ts` — implement `IContentStrategyEngine` using `ProviderFactory.getTextProvider()` and `ProviderFactory.getImageProvider()`
  - [x] 5.2 Implement `planContent()` — analyze topic, decide single vs carousel (auto mode), generate caption + images
  - [x] 5.3 Implement `planCarousel()` — generate N slides with sequential indexing, headlines, body text, images
  - [x] 5.4 Implement `generateCaption()` — call text provider, enforce 2200 char limit, include hook + CTA
  - [x] 5.5 Implement `generateImages()` — call image provider, enforce Instagram dimensions (1080×1080, 1080×1350, 1080×608), use `sharp` for resize
  - [x] 5.6 Create `src/content-strategy/content-strategy.module.ts` — NestJS module importing ProvidersModule
  - [x] 5.7 Unit test: planContent returns valid ContentPlan for single/carousel/auto
  - [x] 5.8 Unit test: caption length enforcement, image dimension validation
  - [x] 5.9 Property test (fast-check): Image Count Invariant — single=1, carousel=2-10 (Property 2)
  - [x] 5.10 Property test (fast-check): Caption Length Invariant — caption ≤ 2200 (Property 3)
  - [x] 5.11 Property test (fast-check): Image Dimension Validity — all images match allowed dimensions (Property 5)
  - [x] 5.12 Property test (fast-check): Carousel Slide Sequential Indexing (Property 6)
  - **Validates:** Requirements 3.1–3.7, Properties 2, 3, 5, 6

## Task 6: Optimization Engine

- [x] 6. Optimization engine
  - [x] 6.1 Create `src/optimization/optimization.service.ts` — implement `IOptimizationEngine` using `ProviderFactory.getTextProvider()` for hashtag research
  - [x] 6.2 Implement `optimize()` — research hashtags, format caption (hook → value → CTA), select best post time
  - [x] 6.3 Implement `researchHashtags()` — call text provider, categorize into primary/secondary/trending, enforce max 30
  - [x] 6.4 Implement `getBestPostTime()` — calculate optimal time within next 7 days
  - [x] 6.5 Implement caption formatting with emojis, line breaks, engagement structure
  - [x] 6.6 Create `src/optimization/optimization.module.ts`
  - [x] 6.7 Unit test: hashtag limit enforcement, caption formatting, combined length ≤ 2200
  - [x] 6.8 Property test (fast-check): Hashtag Limit — always ≤ 30 (Property 4)
  - [x] 6.9 Property test (fast-check): Best Post Time Within 7 Days (Property 11)
  - [x] 6.10 Property test (fast-check): Caption + Hashtags Length ≤ 2200 (Property 3)
  - **Validates:** Requirements 4.1–4.5, Properties 3, 4, 11

## Task 7: Instagram Publisher

- [x] 7. Instagram publisher
  - [x] 7.1 Create `src/instagram/instagram-publisher.service.ts` — implement `IInstagramPublisher` using axios for Graph API calls
  - [x] 7.2 Implement `uploadImage()` — upload to public hosting, return URL with signed expiration
  - [x] 7.3 Implement `publishSingle()` — create media container, poll for FINISHED, publish, return permalink
  - [x] 7.4 Implement `publishCarousel()` — create child containers, create carousel container, publish, cleanup on failure
  - [x] 7.5 Implement `checkMediaStatus()` — poll with exponential backoff (2s start, 30s max)
  - [x] 7.6 Implement idempotent publish check — skip if `instagramPostId` already set
  - [x] 7.7 Implement token refresh — detect 190 OAuthException, refresh long-lived token
  - [x] 7.8 Create `src/instagram/instagram.module.ts`
  - [x] 7.9 Unit test: single publish flow, carousel publish flow, idempotent check, token refresh
  - [x] 7.10 Property test (fast-check): Carousel Publish Atomicity — all or nothing (Property 9)
  - [x] 7.11 Property test (fast-check): Idempotent Publishing — no duplicates (Property 8)
  - **Validates:** Requirements 5.1–5.4, 6.1–6.4, 10.1–10.2, Properties 8, 9

## Task 8: Orchestrator Service with Job Queue

- [x] 8. Orchestrator service with BullMQ job queue
  - [x] 8.1 Create `src/orchestrator/orchestrator.service.ts` — implement `IOrchestratorService` with `createPost()`, `getPostStatus()`, `cancelPost()`
  - [x] 8.2 Implement pipeline execution: validate → create record → enqueue → generate → optimize → publish
  - [x] 8.3 Implement input validation: topic non-empty ≤ 500 chars, valid postType, scheduleAt in future
  - [x] 8.4 Implement status tracking with forward-only transitions (queued → generating → optimizing → publishing → published/failed)
  - [x] 8.5 Implement retry logic with exponential backoff (1s, 4s, 16s) for AI provider failures
  - [x] 8.6 Implement rate limit handling — re-enqueue with delay on 429 responses
  - [x] 8.7 Implement scheduled post support — defer publishing via BullMQ delayed jobs
  - [x] 8.8 Create `src/orchestrator/post-generation.processor.ts` — BullMQ processor for POST_GENERATION jobs (max concurrency 3)
  - [x] 8.9 Create `src/orchestrator/orchestrator.module.ts` — import BullModule, register processor
  - [x] 8.10 Unit test: pipeline stages, status transitions, validation, retry logic
  - [x] 8.11 Property test (fast-check): Status Progression forward-only (Property 7)
  - [x] 8.12 Property test (fast-check): Input Validation rejects invalid commands (Property 10)
  - [x] 8.13 Property test (fast-check): Async Immediate Response — always returns queued + jobId (Property 12)
  - [x] 8.14 Property test (fast-check): Schedule Deferral — scheduled posts not published early (Property 13)
  - [x] 8.15 Property test (fast-check): Retry with Exponential Backoff — exactly 3 retries at 1s, 4s, 16s (Property 14)
  - **Validates:** Requirements 2.1–2.7, 7.1–7.6, 8.1–8.3, 9.1–9.5, 13.1–13.3, Properties 7, 10, 12, 13, 14

## Task 9: Telegram Bot Module

- [x] 9. Telegram bot module
  - [x] 9.1 Create `src/telegram/telegram-bot.service.ts` — implement `ITelegramBotService` using nestjs-telegraf
  - [x] 9.2 Implement command parsing: `/post`, `/schedule`, `/status` with flags (--carousel, --style, --slides, --at)
  - [x] 9.3 Implement input sanitization — strip injection patterns before forwarding to AI providers
  - [x] 9.4 Implement per-user rate limiting — max 10 requests/hour, reject with cooldown message
  - [x] 9.5 Implement webhook validation using Telegram secret token
  - [x] 9.6 Implement notification methods: `sendReply()`, `sendPhotoPreview()` for confirmations and errors
  - [x] 9.7 Create `src/telegram/telegram.module.ts` — configure TelegrafModule with bot token from env
  - [x] 9.8 Unit test: command parsing (valid, invalid, missing args, all flag combinations)
  - [x] 9.9 Unit test: rate limiting (accept 10, reject 11th, reset after hour)
  - [x] 9.10 Property test (fast-check): Command Parsing Round-Trip (Property 1)
  - [x] 9.11 Property test (fast-check): Per-User Rate Limiting — max 10/hour (Property 15)
  - **Validates:** Requirements 1.1–1.6, 11.1–11.3, 12.2, 12.4–12.6, Properties 1, 15

## Task 10: App Module Wiring and Integration

- [x] 10. App module wiring and integration
  - [x] 10.1 Update `src/app.module.ts` — import all feature modules (TelegramModule, OrchestratorModule, ContentStrategyModule, OptimizationModule, InstagramModule, ProvidersModule, DatabaseModule, ConfigModule)
  - [x] 10.2 Wire Telegram bot commands to Orchestrator service
  - [x] 10.3 Wire Orchestrator notifications back to Telegram bot (publish confirmations, error messages)
  - [x] 10.4 Verify end-to-end flow with mocked providers: /post command → content generation → optimization → publish → Telegram confirmation
  - [x] 10.5 Integration test: full pipeline with mocked AI providers and Instagram API
  - **Validates:** Requirements 2.2, 11.1–11.3

## Task 11: Security Hardening and Final Validation

- [x] 11. Security hardening and final validation
  - [x] 11.1 Implement Instagram token auto-refresh — schedule check 7 days before expiry
  - [x] 11.2 Implement signed URL generation with expiration for uploaded images
  - [x] 11.3 Verify all API keys loaded from env vars only (no hardcoded values)
  - [x] 11.4 Run full test suite and verify ≥ 80% coverage on service classes
  - [x] 11.5 Create `README.md` section documenting setup: env vars, Redis, Telegram bot setup, Instagram Graph API setup, provider configuration
  - **Validates:** Requirements 12.1, 12.3, 12.7
