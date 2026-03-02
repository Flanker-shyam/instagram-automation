<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://coveralls.io/github/nestjs/nest?branch=master" target="_blank"><img src="https://coveralls.io/repos/github/nestjs/nest/badge.svg?branch=master#9" alt="Coverage" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

---

## Instagram Post Automation — Setup Guide

This project includes an end-to-end Instagram post automation pipeline driven by a Telegram bot. A user sends a command in Telegram (e.g. `/post AI trends in 2025`), and the system orchestrates AI-powered content generation, optimization, and publishing to Instagram via the Graph API.

### Prerequisites

- Node.js >= 18
- Redis server (for BullMQ job queue)
- A Telegram bot token
- An Instagram Business account connected to a Facebook Page
- At least one AI provider API key (OpenAI recommended)

### 1. Environment Variables

Copy `.env.example` to `.env` and fill in the values:

```bash
cp .env.example .env
```

| Variable | Required | Description |
|----------|----------|-------------|
| `TELEGRAM_BOT_TOKEN` | Yes | Bot token from Telegram BotFather |
| `INSTAGRAM_ACCESS_TOKEN` | Yes | Long-lived Page access token for the Instagram Graph API |
| `INSTAGRAM_BUSINESS_ACCOUNT_ID` | Yes | Your Instagram Business Account ID |
| `INSTAGRAM_PAGE_ID` | Yes | The Facebook Page ID linked to your Instagram account |
| `FACEBOOK_APP_ID` | Yes | Facebook App ID (used for token refresh) |
| `FACEBOOK_APP_SECRET` | Yes | Facebook App Secret (used for token refresh) |
| `IMAGE_HOSTING_BASE_URL` | Yes | Public base URL where uploaded images are served (e.g. `https://your-cdn.com`) |
| `IMAGE_SIGNING_SECRET` | Yes | Secret used to generate signed image URLs with expiration |
| `REDIS_URL` | Yes | Redis connection string (default: `redis://localhost:6379`) |
| `AI_DEFAULT_TEXT_PROVIDER` | Yes | ID of the default text provider (e.g. `openai-gpt4o`) |
| `AI_DEFAULT_IMAGE_PROVIDER` | Yes | ID of the default image provider (e.g. `dalle3`) |
| `AI_DEFAULT_TEMPLATE_PROVIDER` | No | ID of the default template provider (leave empty to disable) |
| `AI_PROVIDERS` | Yes | JSON object mapping provider IDs to their configuration (see below) |

### 2. Redis Setup

The system uses BullMQ backed by Redis for asynchronous job processing (content generation, optimization, publishing).

**Install Redis locally:**

```bash
# macOS
brew install redis
brew services start redis

# Ubuntu / Debian
sudo apt update && sudo apt install redis-server
sudo systemctl enable redis-server && sudo systemctl start redis-server

# Docker
docker run -d --name redis -p 6379:6379 redis:7-alpine
```

Verify Redis is running:

```bash
redis-cli ping
# Expected: PONG
```

Set the connection string in `.env`:

```
REDIS_URL=redis://localhost:6379
```

For production, use a managed Redis instance and supply the full connection URL including authentication if needed (e.g. `redis://:password@host:6379`).

### 3. Telegram Bot Setup

1. Open Telegram and search for **@BotFather**.
2. Send `/newbot` and follow the prompts to choose a name and username.
3. BotFather will reply with a bot token — copy it.
4. Set the token in `.env`:
   ```
   TELEGRAM_BOT_TOKEN=123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11
   ```
5. (Optional) Set a webhook for production. During development the app uses polling by default.

**Available bot commands:**

| Command | Description |
|---------|-------------|
| `/post <topic>` | Generate and publish a single post |
| `/post <topic> --carousel` | Generate a carousel post |
| `/post <topic> --carousel --slides 5` | Carousel with specific slide count |
| `/post <topic> --style bold` | Apply a content style (`bold`, `minimalist`, `professional`, `casual`, `educational`) |
| `/schedule <topic> --at 2025-03-01T09:00` | Schedule a post for a future time |
| `/status <jobId>` | Check the status of a queued/in-progress post |

Rate limit: 10 post requests per user per hour.

### 4. Instagram Graph API Setup

Publishing requires an Instagram Business or Creator account connected to a Facebook Page.

**Step 1 — Create a Facebook App:**

1. Go to [developers.facebook.com](https://developers.facebook.com) and create a new app (type: Business).
2. Note the **App ID** and **App Secret** — set them in `.env` as `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET`.

**Step 2 — Connect Instagram to a Facebook Page:**

1. In Instagram settings, switch to a Professional (Business) account.
2. In your Facebook Page settings, connect the Instagram account under **Instagram** > **Connect Account**.

**Step 3 — Generate a Long-Lived Access Token:**

1. In the Facebook App dashboard, go to **Graph API Explorer**.
2. Select your app and request the following permissions:
   - `pages_show_list`
   - `instagram_basic`
   - `instagram_content_publish`
   - `pages_read_engagement`
3. Generate a **User Access Token**, then exchange it for a **Long-Lived Token** (valid ~60 days):
   ```
   GET https://graph.facebook.com/v21.0/oauth/access_token
     ?grant_type=fb_exchange_token
     &client_id={FACEBOOK_APP_ID}
     &client_secret={FACEBOOK_APP_SECRET}
     &fb_exchange_token={SHORT_LIVED_TOKEN}
   ```
4. Then get a **Page Access Token** (which never expires when derived from a long-lived user token):
   ```
   GET https://graph.facebook.com/v21.0/me/accounts?access_token={LONG_LIVED_USER_TOKEN}
   ```
5. Set the Page access token in `.env` as `INSTAGRAM_ACCESS_TOKEN`.

**Step 4 — Get the Instagram Business Account ID:**

```
GET https://graph.facebook.com/v21.0/{PAGE_ID}?fields=instagram_business_account&access_token={PAGE_ACCESS_TOKEN}
```

Set the returned ID in `.env` as `INSTAGRAM_BUSINESS_ACCOUNT_ID`.

The system automatically refreshes the access token 7 days before expiry.

### 5. AI Provider Configuration

Providers are configured via the `AI_PROVIDERS` environment variable as a JSON object. Each key is a unique provider ID, and the value describes its kind, API key, options, and enabled status.

**Example configuration:**

```json
{
  "openai-gpt4o": {
    "kind": "text",
    "apiKey": "sk-your-openai-key",
    "options": { "model": "gpt-4o", "maxTokens": 4096 },
    "enabled": true
  },
  "dalle3": {
    "kind": "image",
    "apiKey": "sk-your-openai-key",
    "options": { "defaultSize": { "width": 1080, "height": 1080 } },
    "enabled": true
  },
  "stability-sdxl": {
    "kind": "image",
    "apiKey": "sk-your-stability-key",
    "options": { "style": "photographic" },
    "enabled": false
  },
  "openclaw": {
    "kind": "template",
    "apiKey": "your-openclaw-key",
    "options": { "defaultTemplateId": "tpl-001" },
    "enabled": false
  }
}
```

Set this as a single-line JSON string in `.env`:

```
AI_PROVIDERS={"openai-gpt4o":{"kind":"text","apiKey":"sk-...","options":{"model":"gpt-4o","maxTokens":4096},"enabled":true},"dalle3":{"kind":"image","apiKey":"sk-...","options":{"defaultSize":{"width":1080,"height":1080}},"enabled":true}}
```

**Provider kinds:**

| Kind | Interface | Built-in Providers |
|------|-----------|-------------------|
| `text` | ITextProvider | `openai-gpt4o` — OpenAI GPT-4o for caption generation, hashtag research, topic analysis |
| `image` | IImageProvider | `dalle3` — DALL·E 3 for image generation; `stability-sdxl` — Stability AI SDXL |
| `template` | ITemplateProvider | `openclaw` — OpenClaw for template-based designs (optional) |

**Default provider selection:**

```
AI_DEFAULT_TEXT_PROVIDER=openai-gpt4o
AI_DEFAULT_IMAGE_PROVIDER=dalle3
AI_DEFAULT_TEMPLATE_PROVIDER=
```

The `AI_DEFAULT_*` variables must reference a provider ID that exists in `AI_PROVIDERS` and has `"enabled": true`. The app will fail at startup with a descriptive error if a referenced provider is missing or disabled.

**Free providers for testing:**

If you don't want to use paid APIs while testing, two free providers are included:

| Provider | Kind | API Key Required | Free Tier |
|----------|------|-----------------|-----------|
| `groq-llama` | text | Yes (free) | Sign up at [console.groq.com](https://console.groq.com) — 14,400 req/day, no credit card |
| `pollinations` | image | No | Completely free, no signup needed |

To use free providers, set your `.env` like this:

```
AI_DEFAULT_TEXT_PROVIDER=groq-llama
AI_DEFAULT_IMAGE_PROVIDER=pollinations
AI_PROVIDERS={"groq-llama":{"kind":"text","apiKey":"gsk_your_groq_key","options":{"model":"llama-3.3-70b-versatile"},"enabled":true},"pollinations":{"kind":"image","apiKey":"unused","options":{},"enabled":true}}
```

When you're ready for production, swap to OpenAI/DALL·E by changing the default provider IDs and adding their config entries.

**Adding a custom provider:**

1. Implement the corresponding interface (`ITextProvider`, `IImageProvider`, or `ITemplateProvider`).
2. Register it in the `ProviderRegistry` during module initialization.
3. Add its configuration to `AI_PROVIDERS` and set it as the default via `AI_DEFAULT_*_PROVIDER`.

No changes to the orchestrator, content strategy engine, or other services are required.

### Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy and configure environment
cp .env.example .env
# Edit .env with your tokens and API keys

# 3. Start Redis
docker run -d --name redis -p 6379:6379 redis:7-alpine

# 4. Run the application
npm run start:dev

# 5. Send a command to your Telegram bot
# /post AI trends in 2025
```

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
