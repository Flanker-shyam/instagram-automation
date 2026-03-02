# Requirements Document

## Introduction

This document defines the requirements for the Instagram Post Automation feature. The system provides an end-to-end pipeline that allows a user to send a command via a Telegram bot, triggering AI-powered content generation (captions, images, carousels), optimization (hashtags, timing, formatting), and automated publishing to Instagram via the Graph API. All processing is handled asynchronously through a BullMQ job queue, with post history persisted to a database.

## Glossary

- **Telegram_Bot_Module**: The NestJS module that receives user commands from Telegram, parses them into structured PostCommand objects, and relays confirmations or errors back to the user.
- **Orchestrator_Service**: The central coordinator service that manages the post creation pipeline, enqueues jobs, and coordinates between strategy, optimization, and publishing components.
- **Content_Strategy_Engine**: The AI-powered service that analyzes a topic and generates a content plan including caption text, images, and layout decisions.
- **Optimization_Engine**: The service that optimizes content for maximum Instagram reach through hashtag research, posting time analysis, and caption formatting.
- **Instagram_Publisher**: The service that handles all communication with the Instagram Graph API for publishing single and carousel posts.
- **Job_Queue**: The BullMQ-based asynchronous job processing system backed by Redis.
- **Post_Record**: The database entity that tracks the full lifecycle of a post from creation through publishing.
- **PostCommand**: A structured object representing a parsed user command containing topic, post type, optional schedule time, and style preferences.
- **ContentPlan**: The output of the Content Strategy Engine containing caption, images, call-to-action, and suggested hashtags.
- **OptimizedContent**: The output of the Optimization Engine containing a formatted caption, ranked hashtags, best posting time, and images.
- **PublishResult**: The result of an Instagram publish operation containing success status, post ID, and permalink.
- **Carousel_Post**: An Instagram post containing 2 to 10 images displayed as swipeable slides.
- **Single_Post**: An Instagram post containing exactly 1 image.
- **Graph_API**: The Instagram Graph API used for programmatic publishing to Instagram Business accounts.
- **ITextProvider**: The interface that any text/caption generation AI service must implement to be used by the system.
- **IImageProvider**: The interface that any image generation AI service must implement to be used by the system.
- **ITemplateProvider**: The interface that any template rendering service must implement to be used by the system.
- **ProviderRegistry**: The singleton registry that holds all available provider implementations, keyed by unique ID.
- **ProviderFactory**: The factory that resolves the currently-active provider for each kind (text, image, template) based on AIProviderConfig.

## Requirements

### Requirement 1: Telegram Command Reception and Parsing

**User Story:** As a user, I want to send commands via Telegram to create Instagram posts, so that I can automate content creation from a familiar chat interface.

#### Acceptance Criteria

1. WHEN a user sends a `/post <topic>` command, THE Telegram_Bot_Module SHALL parse the message into a PostCommand object containing the chat ID, topic, and post type.
2. WHEN a user sends a `/schedule <topic> --at <datetime>` command, THE Telegram_Bot_Module SHALL parse the message into a PostCommand with the scheduleAt field set to the specified datetime.
3. WHEN a user sends a `/status <jobId>` command, THE Telegram_Bot_Module SHALL retrieve and display the current status of the specified post job.
4. WHEN a user sends a command with missing or empty topic text, THE Telegram_Bot_Module SHALL reject the command and send an error message to the user explaining the required format.
5. WHEN a user provides optional flags such as `--carousel`, `--style <style>`, or `--slides <count>`, THE Telegram_Bot_Module SHALL include the corresponding values in the PostCommand object.
6. WHEN a PostCommand is successfully parsed, THE Telegram_Bot_Module SHALL forward the PostCommand to the Orchestrator_Service for processing.

### Requirement 2: Post Creation Pipeline Orchestration

**User Story:** As a user, I want the system to coordinate the full post creation pipeline automatically, so that I only need to provide a topic and the system handles generation, optimization, and publishing.

#### Acceptance Criteria

1. WHEN the Orchestrator_Service receives a PostCommand, THE Orchestrator_Service SHALL create a Post_Record in the database with status `queued` and enqueue a job to the Job_Queue.
2. WHEN the Job_Queue processes a post generation job, THE Orchestrator_Service SHALL execute the pipeline stages in order: content generation, optimization, and publishing.
3. WHILE a post is being processed, THE Orchestrator_Service SHALL update the Post_Record status to reflect the current pipeline stage (queued, generating, optimizing, publishing).
4. WHEN all pipeline stages complete successfully, THE Orchestrator_Service SHALL update the Post_Record status to `published` and store the Instagram permalink.
5. IF any pipeline stage fails after exhausting retries, THEN THE Orchestrator_Service SHALL update the Post_Record status to `failed`, store the error message, and notify the user via the Telegram_Bot_Module.
6. WHEN a PostCommand includes a scheduleAt time in the future, THE Orchestrator_Service SHALL defer publishing until the specified time and set the Post_Record status to `scheduled`.
7. WHEN a user requests cancellation of a scheduled post, THE Orchestrator_Service SHALL remove the job from the Job_Queue and update the Post_Record status accordingly.

### Requirement 3: AI-Powered Content Generation

**User Story:** As a user, I want the system to generate engaging captions and images based on my topic, so that I get high-quality Instagram content without manual creation.

#### Acceptance Criteria

1. WHEN the Content_Strategy_Engine receives a topic with post type `single`, THE Content_Strategy_Engine SHALL generate a ContentPlan containing exactly 1 image, a caption, a call-to-action, and suggested hashtags.
2. WHEN the Content_Strategy_Engine receives a topic with post type `carousel`, THE Content_Strategy_Engine SHALL generate a ContentPlan containing between 2 and 10 slide images, each with a headline and body text, plus a caption and call-to-action.
3. WHEN the Content_Strategy_Engine receives a topic with post type `auto`, THE Content_Strategy_Engine SHALL analyze the topic complexity and select either single or carousel format.
4. THE Content_Strategy_Engine SHALL generate captions that do not exceed 2200 characters in length.
5. THE Content_Strategy_Engine SHALL generate images with dimensions of 1080×1080 (square), 1080×1350 (portrait), or 1080×608 (landscape).
6. WHEN generating carousel slides, THE Content_Strategy_Engine SHALL assign a sequential index to each slide starting from 0 and include a valid image buffer for each slide.
7. IF the AI text provider refuses to generate content due to a content policy violation, THEN THE Content_Strategy_Engine SHALL return a descriptive error indicating the topic was rejected.

### Requirement 4: Content Optimization

**User Story:** As a user, I want my posts to be optimized for maximum reach and engagement, so that I can grow my Instagram following effectively.

#### Acceptance Criteria

1. WHEN the Optimization_Engine receives a ContentPlan, THE Optimization_Engine SHALL research and select up to 30 hashtags ranked by relevance to the topic.
2. WHEN the Optimization_Engine formats a caption, THE Optimization_Engine SHALL structure the caption as: hook line, value content, call-to-action, and hashtags.
3. THE Optimization_Engine SHALL produce an OptimizedContent where the combined length of caption text and hashtags does not exceed 2200 characters.
4. WHEN the Optimization_Engine determines the best posting time, THE Optimization_Engine SHALL select a time within the next 7 days based on audience analytics.
5. THE Optimization_Engine SHALL categorize selected hashtags into primary (high-relevance), secondary (niche), and trending groups.

### Requirement 5: Instagram Single Post Publishing

**User Story:** As a user, I want my single-image posts published to Instagram automatically, so that I do not need to manually upload content.

#### Acceptance Criteria

1. WHEN the Instagram_Publisher receives OptimizedContent with exactly 1 image, THE Instagram_Publisher SHALL upload the image to a publicly accessible URL and create a media container via the Graph_API.
2. WHEN a media container status reaches `FINISHED`, THE Instagram_Publisher SHALL publish the media container and return a PublishResult containing the post ID and permalink.
3. IF the media container status reaches `ERROR`, THEN THE Instagram_Publisher SHALL return a PublishResult with success set to false and a descriptive error message.
4. THE Instagram_Publisher SHALL include the formatted caption and hashtags in the media container creation request.

### Requirement 6: Instagram Carousel Post Publishing

**User Story:** As a user, I want carousel posts with multiple slides published to Instagram, so that I can share richer content in a single post.

#### Acceptance Criteria

1. WHEN the Instagram_Publisher receives OptimizedContent with 2 to 10 images, THE Instagram_Publisher SHALL create individual child media containers for each image via the Graph_API.
2. WHEN all child media containers reach `FINISHED` status, THE Instagram_Publisher SHALL create a carousel container referencing all child containers and publish the carousel.
3. IF any child container creation fails, THEN THE Instagram_Publisher SHALL attempt to delete all previously created child containers and return a failure PublishResult.
4. THE Instagram_Publisher SHALL verify that the number of published carousel items equals the number of images in the OptimizedContent.

### Requirement 7: Post Data Validation and Persistence

**User Story:** As a user, I want my post data validated and stored reliably, so that I have a history of all posts and the system prevents invalid content from being published.

#### Acceptance Criteria

1. THE Orchestrator_Service SHALL validate that the topic field is non-empty and does not exceed 500 characters.
2. THE Orchestrator_Service SHALL validate that the post type is either `single` or `carousel`.
3. THE Orchestrator_Service SHALL validate that the hashtags array does not exceed 30 entries.
4. THE Orchestrator_Service SHALL validate that the caption does not exceed 2200 characters.
5. THE Orchestrator_Service SHALL validate that single posts contain exactly 1 image URL and carousel posts contain between 2 and 10 image URLs.
6. WHEN a scheduleAt value is provided, THE Orchestrator_Service SHALL validate that the datetime is in the future.
7. WHEN a post is published or fails, THE Orchestrator_Service SHALL persist the final Post_Record including status, permalink, error message, and timestamps.

### Requirement 8: Status Tracking and Progression

**User Story:** As a user, I want to check the status of my posts at any time, so that I know where my content is in the pipeline.

#### Acceptance Criteria

1. WHEN a user queries post status, THE Orchestrator_Service SHALL return the current pipeline stage and a progress percentage (0-100).
2. THE Orchestrator_Service SHALL enforce that post status transitions follow the sequence: `queued → generating → optimizing → publishing → published` or `queued → generating → optimizing → publishing → failed`.
3. THE Orchestrator_Service SHALL prevent backward status transitions on any Post_Record.

### Requirement 9: Error Handling and Retry Logic

**User Story:** As a user, I want the system to handle errors gracefully and retry when possible, so that transient failures do not prevent my posts from being published.

#### Acceptance Criteria

1. IF an AI provider API returns a 5xx error or times out, THEN THE Orchestrator_Service SHALL retry the request up to 3 times with exponential backoff (1s, 4s, 16s).
2. IF the Instagram Graph_API returns an OAuthException (error code 190), THEN THE Instagram_Publisher SHALL attempt to refresh the access token using the stored refresh token.
3. IF an image upload fails, THEN THE Instagram_Publisher SHALL retry the upload once, and if the failure is due to format, attempt conversion to JPEG before retrying.
4. IF the Instagram Graph_API returns a rate limit response (HTTP 429), THEN THE Orchestrator_Service SHALL re-enqueue the job with a delay matching the Retry-After header.
5. IF all retries for a pipeline stage are exhausted, THEN THE Orchestrator_Service SHALL mark the post as `failed` and notify the user via the Telegram_Bot_Module with a descriptive error message.

### Requirement 10: Idempotent Publishing

**User Story:** As a user, I want the system to prevent duplicate posts, so that retries or system restarts do not result in the same content being published twice.

#### Acceptance Criteria

1. WHEN the Instagram_Publisher attempts to publish a Post_Record, THE Instagram_Publisher SHALL check whether the Post_Record already has an instagramPostId assigned.
2. IF a Post_Record already has an instagramPostId, THEN THE Instagram_Publisher SHALL skip the publish operation and return the existing PublishResult.

### Requirement 11: User Notification

**User Story:** As a user, I want to receive confirmations and error notifications in Telegram, so that I stay informed about the outcome of my post requests.

#### Acceptance Criteria

1. WHEN a post is successfully published, THE Telegram_Bot_Module SHALL send a confirmation message to the user containing the Instagram permalink.
2. IF a post fails at any pipeline stage, THEN THE Telegram_Bot_Module SHALL send an error message to the user describing the failure reason.
3. WHEN a post is scheduled, THE Telegram_Bot_Module SHALL send a confirmation message to the user indicating the scheduled publish time.

### Requirement 12: Security and Rate Limiting

**User Story:** As a system operator, I want the system to enforce security best practices and rate limits, so that the service is protected from abuse and credential exposure.

#### Acceptance Criteria

1. THE Orchestrator_Service SHALL store all API keys and access tokens in environment variables and not in code or database fields.
2. THE Telegram_Bot_Module SHALL validate incoming webhook requests using the Telegram secret token mechanism.
3. THE Instagram_Publisher SHALL refresh long-lived access tokens automatically 7 days before expiry.
4. THE Telegram_Bot_Module SHALL sanitize user-provided topic text before passing the text to AI providers to prevent prompt injection.
5. THE Telegram_Bot_Module SHALL enforce a per-user rate limit of 10 post requests per hour.
6. IF a user exceeds the rate limit, THEN THE Telegram_Bot_Module SHALL reject the command and inform the user of the remaining cooldown time.
7. THE Instagram_Publisher SHALL use signed URLs with expiration for uploaded images.

### Requirement 13: Asynchronous Job Processing

**User Story:** As a user, I want post creation to be processed asynchronously, so that I receive an immediate acknowledgment and do not have to wait for the full pipeline to complete.

#### Acceptance Criteria

1. WHEN the Orchestrator_Service receives a PostCommand, THE Orchestrator_Service SHALL immediately return a PostResult with status `queued` and a jobId.
2. THE Job_Queue SHALL process post generation jobs with a maximum concurrency of 3 to avoid overwhelming AI API rate limits.
3. WHEN a scheduled post's publish time arrives, THE Job_Queue SHALL automatically trigger the publishing stage of the pipeline.

### Requirement 14: Configurable AI Providers

**User Story:** As a system operator, I want to configure and swap AI models and providers through configuration rather than code changes, so that I can adopt new models, optimize costs, or switch vendors without redeploying.

#### Acceptance Criteria

1. THE system SHALL define provider interfaces (ITextProvider, IImageProvider, ITemplateProvider) that abstract all AI service interactions behind a common contract.
2. THE system SHALL support registering multiple concrete provider implementations for each interface (e.g., OpenAI GPT-4o and Anthropic Claude for text, DALL·E 3 and Stability AI for images).
3. THE system SHALL resolve the active provider for each kind (text, image, template) at runtime based on the `defaultTextProvider`, `defaultImageProvider`, and `defaultTemplateProvider` fields in AIProviderConfig.
4. WHEN the AIProviderConfig references a provider ID that is not registered or is disabled, THE system SHALL fail at startup with a descriptive error message identifying the missing provider.
5. THE system SHALL allow adding a new provider by implementing the corresponding interface and registering it in the ProviderRegistry, with no changes required to the Orchestrator, Content Strategy Engine, or other consuming services.
6. THE system SHALL load provider configuration (API keys, default selections, provider-specific options) from environment variables or a configuration file, never from hardcoded values.
