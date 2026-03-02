export enum PostStatusEnum {
  QUEUED = 'queued',
  GENERATING = 'generating',
  OPTIMIZING = 'optimizing',
  PUBLISHING = 'publishing',
  PUBLISHED = 'published',
  FAILED = 'failed',
  SCHEDULED = 'scheduled',
}

/** Allowed status transitions (forward-only) */
export const STATUS_TRANSITIONS: Record<string, string[]> = {
  [PostStatusEnum.QUEUED]: [PostStatusEnum.GENERATING, PostStatusEnum.FAILED],
  [PostStatusEnum.GENERATING]: [PostStatusEnum.OPTIMIZING, PostStatusEnum.FAILED],
  [PostStatusEnum.OPTIMIZING]: [PostStatusEnum.PUBLISHING, PostStatusEnum.FAILED],
  [PostStatusEnum.PUBLISHING]: [PostStatusEnum.PUBLISHED, PostStatusEnum.FAILED],
  [PostStatusEnum.PUBLISHED]: [],
  [PostStatusEnum.FAILED]: [],
  [PostStatusEnum.SCHEDULED]: [PostStatusEnum.PUBLISHING, PostStatusEnum.FAILED],
};

/** Instagram platform limits */
export const INSTAGRAM_LIMITS = {
  MAX_CAPTION_LENGTH: 2200,
  MAX_HASHTAGS: 30,
  MAX_CAROUSEL_IMAGES: 10,
  MIN_CAROUSEL_IMAGES: 2,
  SINGLE_IMAGE_COUNT: 1,
} as const;

/** Valid Instagram image dimensions */
export const VALID_IMAGE_DIMENSIONS = [
  { width: 1080, height: 1080 }, // square
  { width: 1080, height: 1350 }, // portrait
  { width: 1080, height: 608 },  // landscape
] as const;

/** Topic validation */
export const TOPIC_MAX_LENGTH = 500;

/** Retry configuration */
export const RETRY_CONFIG = {
  MAX_RETRIES: 3,
  BACKOFF_DELAYS_MS: [1000, 4000, 16000],
} as const;

/** Job queue configuration */
export const QUEUE_CONFIG = {
  POST_GENERATION_QUEUE: 'post-generation',
  MAX_CONCURRENCY: 3,
} as const;

/** Rate limiting */
export const RATE_LIMIT = {
  MAX_REQUESTS_PER_HOUR: 10,
  WINDOW_MS: 60 * 60 * 1000,
} as const;
