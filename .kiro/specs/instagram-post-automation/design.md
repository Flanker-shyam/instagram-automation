# Design Document: Instagram Post Automation

## Overview

This feature builds an end-to-end Instagram post automation pipeline driven by a Telegram bot interface. A user sends a command in Telegram (e.g., `/post <topic>`), and the system orchestrates AI-powered content generation — including caption text, single images, and carousel posts — then publishes the result to Instagram via the Graph API. Every piece of generated content is optimized for reach and follower growth through hashtag research, optimal posting time scheduling, and engagement-driven formatting.

The system is built as a set of NestJS modules within the existing `automate-social-media` project. It leverages external AI services for content generation (OpenAI GPT-4o for text/strategy, DALL·E 3 or Stability AI for images, and optionally OpenClaw for template-based designs) and the official Instagram Graph API (via a Facebook Business account) for publishing. A job queue (BullMQ + Redis) handles asynchronous generation and posting workflows, and a simple SQLite/PostgreSQL store tracks post history and analytics.

The architecture is intentionally modular: each AI provider, the Telegram integration, and the Instagram publishing layer are isolated behind interfaces so they can be swapped or extended independently.

## Architecture

```mermaid
graph TD
    TG[Telegram Bot] -->|/post topic| CMD[Command Parser]
    CMD --> ORCH[Orchestrator Service]
    ORCH --> STRAT[Content Strategy Engine]
    STRAT --> TXT[Text Generator - OpenAI GPT-4o]
    STRAT --> IMG[Image Generator - DALL·E 3 / Stability AI]
    STRAT --> TPL[Template Engine - OpenClaw / Canva API]
    ORCH --> OPT[Optimization Engine]
    OPT --> HASH[Hashtag Research]
    OPT --> SCHED[Schedule Optimizer]
    ORCH --> PUB[Instagram Publisher]
    PUB --> IGAPI[Instagram Graph API]
    ORCH --> DB[(Post History DB)]
    ORCH --> QUEUE[Job Queue - BullMQ]
    QUEUE --> ORCH
```

### Sequence Diagram: Main Post Creation Flow

```mermaid
sequenceDiagram
    participant U as User (Telegram)
    participant TB as Telegram Bot Module
    participant O as Orchestrator
    participant Q as Job Queue (BullMQ)
    participant SE as Content Strategy Engine
    participant TG as Text Generator (GPT-4o)
    participant IG as Image Generator (DALL·E 3)
    participant OE as Optimization Engine
    participant IP as Instagram Publisher
    participant API as Instagram Graph API

    U->>TB: /post "AI trends in 2025"
    TB->>O: createPost({ topic, postType?, scheduleAt? })
    O->>Q: enqueue(POST_GENERATION, payload)
    Q->>O: process job
    O->>SE: analyzeTopicAndPlan(topic)
    SE->>TG: generateCaption(topic, style, platform)
    TG-->>SE: caption + CTA
    SE->>IG: generateImage(topic, style, dimensions)
    IG-->>SE: imageUrl / imageBuffer
    SE-->>O: ContentPlan { caption, images[], hashtags[] }
    O->>OE: optimize(contentPlan)
    OE-->>O: OptimizedContent { caption, hashtags, bestPostTime }
    O->>IP: publish(optimizedContent)
    IP->>API: POST /me/media + POST /me/media_publish
    API-->>IP: { id, permalink }
    IP-->>O: PublishResult
    O->>TB: sendConfirmation(user, permalink)
    TB->>U: "✅ Posted! [link]"
```

### Sequence Diagram: Carousel Post Flow

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant SE as Content Strategy Engine
    participant IG as Image Generator
    participant IP as Instagram Publisher
    participant API as Instagram Graph API

    O->>SE: planCarousel(topic, slideCount)
    loop For each slide
        SE->>IG: generateSlide(slideContent, index)
        IG-->>SE: slideImage
    end
    SE-->>O: CarouselPlan { slides[], caption }
    O->>IP: publishCarousel(carouselPlan)
    loop For each slide image
        IP->>API: POST /me/media (is_carousel_item=true)
        API-->>IP: { creation_id }
    end
    IP->>API: POST /me/media (carousel_container, children[])
    API-->>IP: { creation_id }
    IP->>API: POST /me/media_publish
    API-->>IP: { id, permalink }
```

## Components and Interfaces

### Component 1: Telegram Bot Module

**Purpose**: Receives user commands from Telegram, parses them, and dispatches to the Orchestrator. Sends confirmations and error messages back to the user.

**Interface**:
```typescript
interface ITelegramBotService {
  /** Start listening for Telegram updates */
  start(): Promise<void>;

  /** Parse incoming message into a structured command */
  parseCommand(message: TelegramMessage): PostCommand | null;

  /** Send a text reply to the user */
  sendReply(chatId: string, text: string): Promise<void>;

  /** Send a photo with caption back to the user for preview */
  sendPhotoPreview(chatId: string, imageUrl: string, caption: string): Promise<void>;
}

interface PostCommand {
  chatId: string;
  topic: string;
  postType: 'single' | 'carousel' | 'auto';
  slideCount?: number;       // for carousel, default 5
  scheduleAt?: Date;         // optional scheduled time
  style?: string;            // e.g. "minimalist", "bold", "professional"
}
```

**Responsibilities**:
- Listen for `/post`, `/schedule`, `/status` commands
- Validate command arguments
- Forward structured commands to Orchestrator
- Relay publish confirmations and errors to user

### Component 2: Orchestrator Service

**Purpose**: Central coordinator that manages the end-to-end post creation pipeline. Enqueues jobs, coordinates between strategy, optimization, and publishing.

**Interface**:
```typescript
interface IOrchestratorService {
  /** Main entry point: create and publish a post */
  createPost(command: PostCommand): Promise<PostResult>;

  /** Get status of a queued/in-progress post */
  getPostStatus(jobId: string): Promise<PostStatus>;

  /** Cancel a scheduled post */
  cancelPost(jobId: string): Promise<boolean>;
}

interface PostResult {
  jobId: string;
  status: 'queued' | 'processing' | 'published' | 'scheduled' | 'failed';
  permalink?: string;
  error?: string;
}

type PostStatus = {
  jobId: string;
  stage: 'queued' | 'generating_text' | 'generating_images' | 'optimizing' | 'publishing' | 'done' | 'failed';
  progress: number;  // 0-100
  result?: PostResult;
};
```

**Responsibilities**:
- Enqueue post generation jobs to BullMQ
- Coordinate the pipeline: strategy → optimization → publish
- Track job progress and persist post history
- Handle retries and error recovery

### Component 3: Content Strategy Engine

**Purpose**: Analyzes the topic and generates a content plan including text, images, and layout decisions.

**Interface**:
```typescript
interface IContentStrategyEngine {
  /** Analyze topic and produce a full content plan */
  planContent(topic: string, postType: 'single' | 'carousel' | 'auto'): Promise<ContentPlan>;

  /** Generate caption text for a given topic */
  generateCaption(topic: string, style: ContentStyle): Promise<CaptionResult>;

  /** Generate image(s) for a given topic */
  generateImages(topic: string, count: number, style: ContentStyle): Promise<ImageResult[]>;

  /** Plan carousel slides with individual content per slide */
  planCarousel(topic: string, slideCount: number): Promise<CarouselPlan>;
}

interface ContentPlan {
  postType: 'single' | 'carousel';
  caption: string;
  callToAction: string;
  images: ImageResult[];
  suggestedHashtags: string[];
}

interface CaptionResult {
  caption: string;
  callToAction: string;
  hooks: string[];           // attention-grabbing first lines
}

interface ImageResult {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  altText: string;
}

interface CarouselPlan {
  slides: CarouselSlide[];
  caption: string;
  callToAction: string;
}

interface CarouselSlide {
  index: number;
  headline: string;
  bodyText: string;
  image: ImageResult;
}

interface ContentStyle {
  tone: 'professional' | 'casual' | 'bold' | 'minimalist' | 'educational';
  colorScheme?: string;
  fontStyle?: string;
}
```

**Responsibilities**:
- Decide post type (single vs carousel) based on topic complexity
- Generate engaging captions with hooks and CTAs
- Coordinate image generation across providers
- Structure carousel slides for maximum engagement

### Component 4: Optimization Engine

**Purpose**: Optimizes content for maximum reach and follower growth through hashtag research, timing analysis, and content formatting.

**Interface**:
```typescript
interface IOptimizationEngine {
  /** Optimize a content plan for reach */
  optimize(plan: ContentPlan): Promise<OptimizedContent>;

  /** Research best hashtags for a topic */
  researchHashtags(topic: string, count: number): Promise<HashtagSet>;

  /** Determine optimal posting time */
  getBestPostTime(timezone: string): Promise<Date>;
}

interface OptimizedContent {
  caption: string;            // formatted with line breaks, emojis
  hashtags: string[];         // ranked by relevance and reach
  bestPostTime: Date;
  estimatedReach: 'low' | 'medium' | 'high';
  images: ImageResult[];
}

interface HashtagSet {
  primary: string[];          // high-relevance, moderate competition
  secondary: string[];        // niche, lower competition
  trending: string[];         // currently trending related tags
}
```

**Responsibilities**:
- Research and rank hashtags by relevance and competition
- Format captions with engagement-optimized structure (hook → value → CTA)
- Determine best posting time based on audience analytics
- Add emojis, line breaks, and formatting for readability

### Component 5: Instagram Publisher

**Purpose**: Handles all communication with the Instagram Graph API, including single image posts, carousel posts, and status checking.

**Interface**:
```typescript
interface IInstagramPublisher {
  /** Publish a single image post */
  publishSingle(content: OptimizedContent): Promise<PublishResult>;

  /** Publish a carousel post */
  publishCarousel(content: OptimizedContent): Promise<PublishResult>;

  /** Check if a media container is ready */
  checkMediaStatus(containerId: string): Promise<MediaStatus>;

  /** Upload image to a hosting service and return public URL */
  uploadImage(image: ImageResult): Promise<string>;
}

interface PublishResult {
  success: boolean;
  postId?: string;
  permalink?: string;
  error?: string;
}

type MediaStatus = 'IN_PROGRESS' | 'FINISHED' | 'ERROR';
```

**Responsibilities**:
- Upload images to a publicly accessible URL (required by Graph API)
- Create media containers via Graph API
- Handle carousel container creation with children
- Poll for media readiness before publishing
- Return permalink for user confirmation

## Provider Abstraction Layer

The provider abstraction makes AI models and services configurable and swappable at runtime through environment configuration. Each provider type (text, image, template) has a well-defined interface. Concrete implementations are registered in a central Provider Registry, and a Factory resolves the active provider based on `AIProviderConfig`.

### Provider Interfaces

```typescript
/** Any provider that generates caption / strategy text */
interface ITextProvider {
  readonly id: string;                 // unique key, e.g. 'openai-gpt4o'
  readonly kind: 'text';

  generateCaption(topic: string, style: ContentStyle): Promise<CaptionResult>;
  generateHashtags(topic: string, count: number): Promise<string[]>;
  analyzeTopicComplexity(topic: string): Promise<'simple' | 'moderate' | 'complex'>;
}

/** Any provider that generates images */
interface IImageProvider {
  readonly id: string;
  readonly kind: 'image';

  generateImage(prompt: string, dimensions: ImageDimensions): Promise<ImageResult>;
  generateBatch(prompts: string[], dimensions: ImageDimensions): Promise<ImageResult[]>;
  supportsStyle(style: string): boolean;
}

/** Any provider that renders template-based designs */
interface ITemplateProvider {
  readonly id: string;
  readonly kind: 'template';

  renderTemplate(templateId: string, variables: Record<string, string>): Promise<ImageResult>;
  listTemplates(): Promise<TemplateInfo[]>;
}

type ImageDimensions = { width: number; height: number };
type TemplateInfo = { id: string; name: string; previewUrl: string };
```

### Provider Registry & Factory

```typescript
/**
 * Singleton registry that holds all available provider implementations.
 * Providers self-register at module init time.
 */
class ProviderRegistry {
  private textProviders   = new Map<string, ITextProvider>();
  private imageProviders  = new Map<string, IImageProvider>();
  private templateProviders = new Map<string, ITemplateProvider>();

  registerText(provider: ITextProvider): void {
    this.textProviders.set(provider.id, provider);
  }

  registerImage(provider: IImageProvider): void {
    this.imageProviders.set(provider.id, provider);
  }

  registerTemplate(provider: ITemplateProvider): void {
    this.templateProviders.set(provider.id, provider);
  }

  getText(id: string): ITextProvider { /* throws if not found */ }
  getImage(id: string): IImageProvider { /* throws if not found */ }
  getTemplate(id: string): ITemplateProvider { /* throws if not found */ }

  listText(): ITextProvider[] { return [...this.textProviders.values()]; }
  listImage(): IImageProvider[] { return [...this.imageProviders.values()]; }
  listTemplate(): ITemplateProvider[] { return [...this.templateProviders.values()]; }
}

/**
 * Factory that resolves the currently-active provider for each kind
 * based on AIProviderConfig (loaded from env / config).
 */
class ProviderFactory {
  constructor(
    private registry: ProviderRegistry,
    private config: AIProviderConfig,
  ) {}

  getTextProvider(): ITextProvider {
    return this.registry.getText(this.config.defaultTextProvider);
  }

  getImageProvider(): IImageProvider {
    return this.registry.getImage(this.config.defaultImageProvider);
  }

  getTemplateProvider(): ITemplateProvider | null {
    if (!this.config.defaultTemplateProvider) return null;
    return this.registry.getTemplate(this.config.defaultTemplateProvider);
  }
}
```

### Adding a New Provider

To add a new AI provider (e.g., Midjourney for images):

```typescript
// 1. Implement the interface
class MidjourneyImageProvider implements IImageProvider {
  readonly id = 'midjourney';
  readonly kind = 'image' as const;

  constructor(private apiKey: string, private options: Record<string, unknown>) {}

  async generateImage(prompt: string, dimensions: ImageDimensions): Promise<ImageResult> {
    // call Midjourney API ...
  }

  async generateBatch(prompts: string[], dimensions: ImageDimensions): Promise<ImageResult[]> {
    return Promise.all(prompts.map(p => this.generateImage(p, dimensions)));
  }

  supportsStyle(style: string): boolean {
    return ['photographic', 'artistic', 'anime'].includes(style);
  }
}

// 2. Register it during module initialization
registry.registerImage(new MidjourneyImageProvider(apiKey, opts));

// 3. Set it as default via config / env variable
//    AI_DEFAULT_IMAGE_PROVIDER=midjourney
```

### Architecture with Provider Abstraction

```mermaid
graph TD
    ORCH[Orchestrator Service] --> PF[Provider Factory]
    PF --> PR[Provider Registry]
    PR --> OAI[OpenAI GPT-4o<br/>ITextProvider]
    PR --> CLD[Anthropic Claude<br/>ITextProvider]
    PR --> DAL[DALL·E 3<br/>IImageProvider]
    PR --> STB[Stability AI<br/>IImageProvider]
    PR --> MJ[Midjourney<br/>IImageProvider]
    PR --> OC[OpenClaw<br/>ITemplateProvider]
    PR --> CV[Canva<br/>ITemplateProvider]
    PF -->|resolves default| STRAT[Content Strategy Engine]
    STRAT -->|uses ITextProvider| TXT[Text Generation]
    STRAT -->|uses IImageProvider| IMG[Image Generation]
    STRAT -->|uses ITemplateProvider| TPL[Template Rendering]
    CFG[AIProviderConfig<br/>env / config] --> PF
```

## Data Models

### Model 1: Post Record

```typescript
interface PostRecord {
  id: string;                          // UUID
  chatId: string;                      // Telegram chat ID
  topic: string;
  postType: 'single' | 'carousel';
  status: 'queued' | 'generating' | 'optimizing' | 'publishing' | 'published' | 'failed' | 'scheduled';
  caption: string;
  hashtags: string[];
  imageUrls: string[];
  instagramPostId?: string;
  permalink?: string;
  scheduledAt?: Date;
  publishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  error?: string;
  metadata: PostMetadata;
}

interface PostMetadata {
  style: ContentStyle;
  slideCount?: number;
  estimatedReach: 'low' | 'medium' | 'high';
  generationTimeMs: number;
  aiProvider: string;                  // which AI generated the content
  imageProvider: string;               // which AI generated images
}
```

**Validation Rules**:
- `topic` must be non-empty, max 500 characters
- `postType` must be 'single' or 'carousel'
- `hashtags` max 30 (Instagram limit)
- `caption` max 2200 characters (Instagram limit)
- `imageUrls` max 10 for carousel (Instagram limit), exactly 1 for single
- `scheduledAt` must be in the future if provided

### Model 2: AI Provider Configuration

```typescript
interface AIProviderConfig {
  /** Which registered text provider to use by default */
  defaultTextProvider: string;           // e.g. 'openai-gpt4o', 'anthropic-claude'
  /** Which registered image provider to use by default */
  defaultImageProvider: string;          // e.g. 'dalle3', 'stability-sdxl'
  /** Which registered template provider to use by default (optional) */
  defaultTemplateProvider?: string;      // e.g. 'openclaw', 'canva'

  /** All configured providers keyed by their unique ID */
  providers: Record<string, ProviderEntry>;
}

interface ProviderEntry {
  kind: 'text' | 'image' | 'template';
  apiKey: string;
  /** Provider-specific options (model name, default size, etc.) */
  options: Record<string, unknown>;
  enabled: boolean;
}

// Example runtime config (loaded from env / config file):
// {
//   defaultTextProvider: 'openai-gpt4o',
//   defaultImageProvider: 'dalle3',
//   providers: {
//     'openai-gpt4o':    { kind: 'text',  apiKey: '...', options: { model: 'gpt-4o', maxTokens: 4096 }, enabled: true },
//     'anthropic-claude': { kind: 'text',  apiKey: '...', options: { model: 'claude-sonnet-4-20250514' }, enabled: true },
//     'dalle3':          { kind: 'image', apiKey: '...', options: { defaultSize: { width: 1080, height: 1080 } }, enabled: true },
//     'stability-sdxl':  { kind: 'image', apiKey: '...', options: { defaultSize: { width: 1080, height: 1080 }, style: 'photographic' }, enabled: true },
//     'openclaw':        { kind: 'template', apiKey: '...', options: { defaultTemplateId: 'tpl-001' }, enabled: false },
//   }
// }
```
```

### Model 3: Instagram API Configuration

```typescript
interface InstagramConfig {
  accessToken: string;                 // Long-lived page access token
  instagramBusinessAccountId: string;
  pageId: string;                      // Facebook Page ID
  imageHostingBaseUrl: string;         // Public URL base for uploaded images
}
```

## AI Tools Comparison and Recommendations

| Tool | Purpose | Pros | Cons | Recommendation |
|------|---------|------|------|----------------|
| **OpenAI GPT-4o** | Caption generation, hashtag research, content strategy | Best text quality, function calling support, reliable API | Cost per token, rate limits | **Primary text generator** |
| **DALL·E 3** | Image generation | High quality, good prompt adherence, OpenAI ecosystem | $0.04-0.12/image, no fine-tuning | **Primary image generator** |
| **Stability AI (SDXL)** | Image generation | Cheaper, more control, fine-tuning possible | Requires more prompt engineering | **Fallback image generator** |
| **OpenClaw** | Template-based design | Pre-designed templates, brand consistency | Less flexible, newer tool | **Optional for branded content** |
| **Canva API** | Template-based design | Huge template library, professional designs | API access costs, rate limits | **Alternative to OpenClaw** |
| **RapidAPI Hashtag APIs** | Hashtag research | Real-time trending data | Additional API dependency | **Optional enhancement** |

**Recommended Stack**: OpenAI GPT-4o (text) + DALL·E 3 (images) + OpenClaw (templates, optional)

## Key Functions with Formal Specifications

### Function 1: createPost()

```typescript
async function createPost(command: PostCommand): Promise<PostResult>
```

**Preconditions:**
- `command.topic` is non-empty string, length ≤ 500
- `command.chatId` is valid Telegram chat ID
- `command.postType` is one of `'single' | 'carousel' | 'auto'`
- If `command.scheduleAt` is provided, it must be a future Date
- AI provider API keys are configured and valid
- Instagram access token is valid and not expired

**Postconditions:**
- Returns `PostResult` with `status !== undefined`
- If `status === 'queued'`, a BullMQ job exists with the returned `jobId`
- If `status === 'published'`, `permalink` is a valid Instagram URL
- If `status === 'failed'`, `error` contains a descriptive message
- A `PostRecord` is persisted in the database

**Loop Invariants:** N/A (async pipeline, no loops)

### Function 2: planContent()

```typescript
async function planContent(
  topic: string,
  postType: 'single' | 'carousel' | 'auto'
): Promise<ContentPlan>
```

**Preconditions:**
- `topic` is non-empty string
- Text AI provider is reachable
- Image AI provider is reachable

**Postconditions:**
- `ContentPlan.caption` length ≤ 2200 characters
- `ContentPlan.images` length is 1 for single, 2-10 for carousel
- `ContentPlan.suggestedHashtags` length ≤ 30
- All images in `ContentPlan.images` have dimensions suitable for Instagram (1080×1080, 1080×1350, or 1080×608)
- If `postType === 'auto'`, the engine decides single vs carousel based on topic complexity

**Loop Invariants:**
- For carousel generation: each generated slide `i` has `slide.index === i` and a valid image buffer

### Function 3: optimize()

```typescript
async function optimize(plan: ContentPlan): Promise<OptimizedContent>
```

**Preconditions:**
- `plan` is a valid `ContentPlan` (satisfies planContent postconditions)
- `plan.caption` is non-empty
- `plan.images` has at least 1 image

**Postconditions:**
- `OptimizedContent.caption` contains the original message plus formatting (emojis, line breaks)
- `OptimizedContent.hashtags` is sorted by relevance, length ≤ 30
- `OptimizedContent.bestPostTime` is within the next 7 days
- Caption structure follows: hook line → value content → call to action → hashtags
- Total caption + hashtags length ≤ 2200 characters

**Loop Invariants:** N/A

### Function 4: publishSingle()

```typescript
async function publishSingle(content: OptimizedContent): Promise<PublishResult>
```

**Preconditions:**
- `content.images` has exactly 1 image
- Image is uploaded to a publicly accessible URL
- Instagram access token is valid
- Instagram Business Account ID is configured

**Postconditions:**
- If `success === true`: `postId` and `permalink` are valid Instagram identifiers
- If `success === false`: `error` describes the failure reason
- The media container status was `FINISHED` before publish was attempted
- No partial state: either fully published or not published at all

**Loop Invariants:** N/A

### Function 5: publishCarousel()

```typescript
async function publishCarousel(content: OptimizedContent): Promise<PublishResult>
```

**Preconditions:**
- `content.images` has 2-10 images
- All images are uploaded to publicly accessible URLs
- Instagram access token is valid

**Postconditions:**
- If `success === true`: all child containers were created, carousel container was created and published
- If `success === false`: `error` describes which step failed
- Number of published carousel items equals `content.images.length`
- No orphaned media containers on failure (cleanup attempted)

**Loop Invariants:**
- After processing slide `i`: exactly `i` child container IDs have been collected
- All collected container IDs are valid (status = `FINISHED`)

## Algorithmic Pseudocode

### Main Post Creation Pipeline

```typescript
// ALGORITHM: End-to-end post creation pipeline
// INPUT: command: PostCommand
// OUTPUT: PostResult

async function executePostPipeline(command: PostCommand): Promise<PostResult> {
  // ASSERT: command is validated
  const record = await createPostRecord(command);

  try {
    // Step 1: Generate content plan
    await updateStatus(record.id, 'generating');
    const plan = await contentStrategy.planContent(command.topic, command.postType);
    // ASSERT: plan.caption.length <= 2200
    // ASSERT: plan.images.length >= 1

    // Step 2: Optimize for reach
    await updateStatus(record.id, 'optimizing');
    const optimized = await optimizationEngine.optimize(plan);
    // ASSERT: optimized.hashtags.length <= 30
    // ASSERT: optimized.caption includes hook + CTA

    // Step 3: Schedule or publish immediately
    if (command.scheduleAt && command.scheduleAt > new Date()) {
      await schedulePost(record.id, optimized, command.scheduleAt);
      return { jobId: record.id, status: 'scheduled' };
    }

    // Step 4: Publish to Instagram
    await updateStatus(record.id, 'publishing');
    const result = optimized.images.length === 1
      ? await publisher.publishSingle(optimized)
      : await publisher.publishCarousel(optimized);

    // Step 5: Persist result
    await finalizeRecord(record.id, result);

    // ASSERT: result.success implies permalink is valid URL
    return {
      jobId: record.id,
      status: result.success ? 'published' : 'failed',
      permalink: result.permalink,
      error: result.error,
    };
  } catch (error) {
    await updateStatus(record.id, 'failed', error.message);
    return { jobId: record.id, status: 'failed', error: error.message };
  }
}
```

### Carousel Publishing Algorithm

```typescript
// ALGORITHM: Publish carousel to Instagram Graph API
// INPUT: content: OptimizedContent (with 2-10 images)
// OUTPUT: PublishResult

async function publishCarouselToInstagram(content: OptimizedContent): Promise<PublishResult> {
  const childContainerIds: string[] = [];

  try {
    // Step 1: Create child containers for each image
    // LOOP INVARIANT: childContainerIds.length === number of processed images
    for (let i = 0; i < content.images.length; i++) {
      const imageUrl = await uploadImage(content.images[i]);
      const containerId = await createMediaContainer({
        image_url: imageUrl,
        is_carousel_item: true,
      });

      // Poll until container is ready
      await waitForMediaReady(containerId);
      // ASSERT: mediaStatus(containerId) === 'FINISHED'

      childContainerIds.push(containerId);
    }
    // ASSERT: childContainerIds.length === content.images.length

    // Step 2: Create carousel container
    const carouselId = await createMediaContainer({
      media_type: 'CAROUSEL',
      caption: `${content.caption}\n\n${content.hashtags.join(' ')}`,
      children: childContainerIds,
    });

    await waitForMediaReady(carouselId);

    // Step 3: Publish the carousel
    const result = await publishMedia(carouselId);

    return {
      success: true,
      postId: result.id,
      permalink: result.permalink,
    };
  } catch (error) {
    // Cleanup: attempt to delete orphaned containers
    for (const id of childContainerIds) {
      await deleteMediaContainer(id).catch(() => {});
    }
    return { success: false, error: error.message };
  }
}
```

### Content Optimization Algorithm

```typescript
// ALGORITHM: Optimize content for Instagram reach
// INPUT: plan: ContentPlan
// OUTPUT: OptimizedContent

async function optimizeForReach(plan: ContentPlan): Promise<OptimizedContent> {
  // Step 1: Research hashtags
  const hashtags = await researchHashtags(plan.suggestedHashtags);
  // ASSERT: hashtags.primary.length + hashtags.secondary.length + hashtags.trending.length <= 30

  // Step 2: Select top hashtags (mix of types for best reach)
  const selectedHashtags = [
    ...hashtags.trending.slice(0, 5),      // 5 trending
    ...hashtags.primary.slice(0, 15),      // 15 high-relevance
    ...hashtags.secondary.slice(0, 10),    // 10 niche
  ].slice(0, 30);

  // Step 3: Format caption for engagement
  const formattedCaption = formatCaption({
    hook: extractHook(plan.caption),        // first line = attention grabber
    body: plan.caption,
    cta: plan.callToAction || 'Follow for more!',
  });
  // ASSERT: formattedCaption.length + selectedHashtags.join(' ').length <= 2200

  // Step 4: Determine best posting time
  const bestTime = await calculateBestPostTime();

  return {
    caption: formattedCaption,
    hashtags: selectedHashtags,
    bestPostTime: bestTime,
    estimatedReach: estimateReach(selectedHashtags),
    images: plan.images,
  };
}
```

## Example Usage

```typescript
// Example 1: Simple single post from Telegram command
// User sends: /post "AI trends in 2025"
const command: PostCommand = {
  chatId: '123456789',
  topic: 'AI trends in 2025',
  postType: 'auto',
};
const result = await orchestrator.createPost(command);
// result: { jobId: 'abc-123', status: 'queued' }

// Example 2: Carousel post with specific style
// User sends: /post "Top 5 productivity tips" --carousel --style bold
const carouselCommand: PostCommand = {
  chatId: '123456789',
  topic: 'Top 5 productivity tips',
  postType: 'carousel',
  slideCount: 5,
  style: 'bold',
};
const carouselResult = await orchestrator.createPost(carouselCommand);

// Example 3: Scheduled post
// User sends: /schedule "Morning motivation" --at 2025-01-15T09:00
const scheduledCommand: PostCommand = {
  chatId: '123456789',
  topic: 'Morning motivation',
  postType: 'single',
  scheduleAt: new Date('2025-01-15T09:00:00Z'),
};
const scheduledResult = await orchestrator.createPost(scheduledCommand);
// result: { jobId: 'def-456', status: 'scheduled' }

// Example 4: Check post status
const status = await orchestrator.getPostStatus('abc-123');
// status: { jobId: 'abc-123', stage: 'generating_images', progress: 45 }
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Command Parsing Round-Trip

*For any* valid Telegram command string containing a topic, optional flags (--carousel, --style, --slides, --at), parsing the command into a PostCommand and reconstructing the command string should preserve all provided fields (topic, postType, slideCount, style, scheduleAt).

**Validates: Requirements 1.1, 1.2, 1.5**

### Property 2: Image Count Invariant

*For any* generated ContentPlan, if the post type is `single` then the images array contains exactly 1 image, if the post type is `carousel` then the images array contains between 2 and 10 images (inclusive), and if the post type is `auto` then the result is a valid single or carousel format.

**Validates: Requirements 3.1, 3.2, 3.3, 7.5**

### Property 3: Caption and Hashtags Length Invariant

*For any* OptimizedContent produced by the pipeline, the combined character length of the caption text and all hashtags (space-separated) does not exceed 2200 characters.

**Validates: Requirements 3.4, 4.3, 7.4**

### Property 4: Hashtag Limit and Categorization

*For any* OptimizedContent, the hashtags array contains at most 30 entries, and the hashtag research output categorizes hashtags into primary, secondary, and trending groups.

**Validates: Requirements 4.1, 4.5, 7.3**

### Property 5: Image Dimension Validity

*For any* generated image in a ContentPlan, the image dimensions are one of: 1080×1080 (square), 1080×1350 (portrait), or 1080×608 (landscape).

**Validates: Requirement 3.5**

### Property 6: Carousel Slide Sequential Indexing

*For any* generated CarouselPlan with N slides, each slide at position i has index equal to i (starting from 0), and every slide contains a non-empty image buffer.

**Validates: Requirement 3.6**

### Property 7: Status Progression (Forward-Only)

*For any* Post_Record, status transitions follow strictly forward through the sequence: `queued → generating → optimizing → publishing → published|failed`. No backward transitions are permitted, and the status at any point reflects the current pipeline stage.

**Validates: Requirements 2.3, 8.2, 8.3**

### Property 8: Idempotent Publishing

*For any* Post_Record that already has an instagramPostId assigned, attempting to publish the record again results in no new Instagram post being created and the existing PublishResult being returned.

**Validates: Requirements 10.1, 10.2**

### Property 9: Carousel Publish Atomicity

*For any* carousel publish operation, either all child containers are created and the carousel is fully published, or no containers remain on Instagram (cleanup is performed on failure). The number of published carousel items equals the number of images in the input.

**Validates: Requirements 6.3, 6.4**

### Property 10: Input Validation

*For any* PostCommand input, the system rejects commands where the topic is empty or exceeds 500 characters, the post type is not `single` or `carousel`, or the scheduleAt datetime is in the past.

**Validates: Requirements 7.1, 7.2, 7.6**

### Property 11: Best Post Time Within 7 Days

*For any* OptimizedContent, the bestPostTime field is a datetime within the next 7 days from the time of optimization.

**Validates: Requirement 4.4**

### Property 12: Async Immediate Response

*For any* valid PostCommand received by the Orchestrator_Service, the system immediately returns a PostResult with status `queued` and a non-empty jobId, and a corresponding Post_Record is persisted in the database.

**Validates: Requirements 2.1, 13.1**

### Property 13: Schedule Deferral

*For any* PostCommand with a scheduleAt time in the future, the post is not published before the specified scheduleAt time, and the Post_Record status is set to `scheduled`.

**Validates: Requirement 2.6**

### Property 14: Retry with Exponential Backoff

*For any* AI provider API failure (5xx or timeout), the system retries the request exactly 3 times with exponential backoff delays of 1s, 4s, and 16s before marking the post as failed.

**Validates: Requirement 9.1**

### Property 15: Per-User Rate Limiting

*For any* user, the Telegram_Bot_Module accepts at most 10 post requests per hour. The 11th request within the same hour window is rejected with a message indicating the remaining cooldown time.

**Validates: Requirement 12.5**

### Property 16: Provider Substitutability

*For any* two providers implementing the same interface (ITextProvider, IImageProvider, or ITemplateProvider), swapping the default provider in AIProviderConfig and restarting the pipeline produces output that satisfies the same postconditions (caption length ≤ 2200, image dimensions valid, hashtag count ≤ 30) regardless of which concrete provider is active.

**Validates: Requirement 14.1, 14.2, 14.3**

### Property 17: Provider Registry Completeness

*For any* AIProviderConfig, the defaultTextProvider and defaultImageProvider values must reference provider IDs that exist in the ProviderRegistry and are enabled. If a referenced provider is missing or disabled, the system fails fast at startup with a descriptive error.

**Validates: Requirement 14.4, 14.5**

## Error Handling

### Error Scenario 1: AI Provider Unavailable

**Condition**: OpenAI API or image generation API returns 5xx or timeout
**Response**: Retry up to 3 times with exponential backoff (1s, 4s, 16s)
**Recovery**: If all retries fail, mark post as `failed`, notify user via Telegram with suggestion to retry later

### Error Scenario 2: Instagram API Token Expired

**Condition**: Graph API returns 190 (OAuthException) error code
**Response**: Attempt to refresh the long-lived token using the stored refresh token
**Recovery**: If refresh fails, mark post as `failed`, notify user to re-authenticate via the setup flow

### Error Scenario 3: Image Upload Failure

**Condition**: Image cannot be uploaded to public hosting or Instagram rejects the image
**Response**: Retry upload once. If image format issue, attempt conversion to JPEG
**Recovery**: If still failing, fall back to generating a new image with different parameters

### Error Scenario 4: Carousel Partial Failure

**Condition**: Some carousel child containers created but carousel publish fails
**Response**: Attempt to delete all created child containers (cleanup)
**Recovery**: Retry entire carousel creation from scratch (max 2 attempts)

### Error Scenario 5: Rate Limiting

**Condition**: Instagram Graph API returns 429 or rate limit headers indicate throttling
**Response**: Respect `Retry-After` header, re-enqueue job with delay
**Recovery**: Job queue processes the post after the rate limit window expires

### Error Scenario 6: Invalid Topic / Content Policy Violation

**Condition**: AI provider refuses to generate content due to content policy
**Response**: Return descriptive error to user explaining the topic was rejected
**Recovery**: User can retry with a modified topic

## Testing Strategy

### Unit Testing Approach

- Test each service in isolation using mocked dependencies
- Key test cases:
  - Command parsing: valid commands, missing arguments, invalid post types
  - Caption generation: length limits, CTA inclusion, hook extraction
  - Hashtag optimization: deduplication, limit enforcement, relevance ranking
  - Image dimension validation
  - Status transition logic
- Coverage goal: ≥ 80% line coverage on all service classes

### Property-Based Testing Approach

**Property Test Library**: fast-check

- **Caption length property**: For any generated topic string, the optimized caption + hashtags never exceeds 2200 characters
- **Hashtag count property**: For any input, output hashtags array length is ≤ 30
- **Image count property**: Single posts always have exactly 1 image; carousels have 2-10
- **Status machine property**: Status transitions are always forward-progressing (no backward transitions)
- **Idempotency property**: Calling publish twice with the same record ID produces the same result

### Integration Testing Approach

- Test Telegram webhook → Orchestrator flow with a mock Telegram API
- Test full pipeline with mocked AI providers (deterministic responses)
- Test Instagram publishing with Graph API sandbox/test account
- Test BullMQ job processing: enqueue → process → complete/fail
- Test scheduled post execution at the correct time

## Performance Considerations

- **Image generation** is the bottleneck (5-30s per image depending on provider). For carousels, generate images in parallel where the provider allows.
- **BullMQ concurrency**: Limit to 3 concurrent jobs to avoid overwhelming AI API rate limits.
- **Image caching**: Cache generated images for 24 hours to allow retries without regeneration cost.
- **Instagram API polling**: When checking media container status, use exponential backoff (start 2s, max 30s) to avoid unnecessary API calls.
- **Caption generation**: GPT-4o responses typically take 2-5s. Stream responses where possible for progress feedback.

## Security Considerations

- **API keys**: All AI provider keys and Instagram tokens stored in environment variables, never in code or database.
- **Telegram bot token**: Validate incoming webhook requests using Telegram's secret token mechanism.
- **Instagram token rotation**: Long-lived tokens expire after 60 days. Implement automatic refresh 7 days before expiry.
- **Input sanitization**: Sanitize user-provided topics before passing to AI providers to prevent prompt injection.
- **Rate limiting**: Implement per-user rate limiting on the Telegram bot (max 10 posts/hour) to prevent abuse.
- **Image hosting**: Use signed URLs with expiration for uploaded images to prevent unauthorized access.

## Dependencies

| Dependency | Purpose | Version |
|------------|---------|---------|
| `nestjs-telegraf` | Telegram bot framework for NestJS | ^2.7.0 |
| `@nestjs/bull` | BullMQ integration for NestJS | ^10.0.0 |
| `openai` | OpenAI API client (GPT-4o, DALL·E 3) | ^4.x |
| `axios` | HTTP client for Stability AI, Instagram Graph API | ^1.6.0 |
| `sharp` | Image processing (resize, format conversion) | ^0.33.0 |
| `@nestjs/config` | Environment variable management | ^3.x |
| `@nestjs/typeorm` or `prisma` | Database ORM for post history | latest |
| `ioredis` | Redis client for BullMQ | ^5.x |
| `uuid` | UUID generation for post records | ^9.x |
