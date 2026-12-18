# Seedwatch

Seedwatch watches startup-news RSS feeds for new seed and pre-seed announcements, extracts factual details, optionally looks up founder contact information, and organizes leads in Postgres. It does **not** write or send outreach emails.

## Architecture

```mermaid
flowchart LR
  Sources[Source adapters: YC OSS JSON + RSS feeds] --> Poll[Feed poll job]
  Poll --> Filter[Seed filter and URL dedupe]
  Filter --> Extract[Gemini primary / Groq fallback]
  Extract --> Enrich[Apollo people enrichment + DNS pattern fallback]
  Enrich --> Repo[Prisma repositories]
  Repo --> DB[(Postgres: Supabase or Neon)]
  Repo --> Bot[grammY Telegram bot]
  Bot --> User[Allowlisted chat IDs]
  Cron[10-min poll / 30-min cleanup] --> Poll
  Cron --> Cleanup[Retention cleanup]
  Cleanup --> DB
  Health[GET /health] --> Worker[Worker process]
```

External APIs are behind provider interfaces. The composition root in `src/main.ts` constructs those adapters and passes their dependencies explicitly.

## Local setup

Requirements: Node.js 20+, npm, and a reachable PostgreSQL database (for example, Supabase or Neon).

```sh
npm ci
cp .env.example .env
npm run db:generate
npm run db:migrate
npm run dev
```

Set `DATABASE_URL` and `DIRECT_URL` in `.env` to your PostgreSQL connection strings. The Prisma schema is provider-neutral PostgreSQL.

Production build and worker:

```sh
npm run build
npm start
```

The worker exposes `GET /health` on `PORT` (default 3000); it returns 503 when the database check fails. Migrations are not automatically run at worker startup; run `npm run db:migrate` as a deployment step.
The production image contains the generated Prisma client needed by the app, but no database server, Prisma CLI, or migration files. Run migrations from your development machine, CI, or a migration job with the development dependencies installed and `DIRECT_URL` configured.

## Environment

| Variable                       |    Required | Default                 | Description                                                   |
| ------------------------------ | ----------: | ----------------------- | ------------------------------------------------------------- |
| `DATABASE_URL`                 |         Yes | —                       | PostgreSQL pooled/runtime connection string                   |
| `DIRECT_URL`                   |         Yes | —                       | Direct PostgreSQL URL used by Prisma migrations               |
| `GEMINI_API_KEY`               | Conditional | —                       | Google AI Studio key; configure at least one extraction key   |
| `GEMINI_MODEL`                 |          No | `gemini-3.5-flash-lite` | Gemini extraction model                                       |
| `GROQ_API_KEY`                 | Conditional | —                       | Groq key; configure at least one extraction key               |
| `GROQ_MODEL`                   |          No | `openai/gpt-oss-20b`    | Groq extraction model                                         |
| `LEAD_EXTRACTOR_PRIMARY`       |          No | `gemini`                | Preferred provider; the other configured provider is fallback |
| `APOLLO_API_KEY`               |          No | —                       | Optional scoped Apollo key for `api/v1/people/match`          |
| `TELEGRAM_BOT_TOKEN`           |         Yes | —                       | Token created with @BotFather                                 |
| `TELEGRAM_ALLOWED_CHAT_IDS`    |         Yes | —                       | Comma-separated numeric chat IDs; all other chats are ignored |
| `FEED_URLS`                    |          No | Built-in source list    | Comma-separated RSS/Atom feed URLs                            |
| `SEC_ENABLED`                  |          No | `false`                 | Enable public SEC EDGAR Form D supporting signals             |
| `SEC_CONTACT_EMAIL`            | Conditional | —                       | Real contact email sent in the SEC User-Agent                 |
| `DEFI_LLAMA_ENABLED`           |          No | `true`                  | Enable public DefiLlama protocol discovery                    |
| `CAREERS_URLS`                 |          No | —                       | Lever, Greenhouse or Ashby public careers API URLs            |
| `SOURCE_REQUEST_TIMEOUT_MS`    |          No | `15000`                 | Per-source request timeout                                    |
| `SOURCE_MIN_INTERVAL_MS`       |          No | `1000`                  | Minimum source request interval                               |
| `SOURCE_MAX_CONCURRENT`        |          No | `3`                     | Maximum concurrent source jobs                                |
| `POLL_CRON`                    |          No | `*/10 * * * *`          | Feed polling schedule                                         |
| `MAX_APOLLO_LOOKUPS_PER_DAY`   |          No | `10`                    | Persistent per-UTC-day cap on Apollo enrichment requests      |
| `CLEANUP_BATCH_SIZE`           |          No | `500`                   | Maximum rows removed per database delete                      |
| `NEW_LEAD_RETENTION_DAYS`      |          No | `45`                    | Retention for untouched `new` leads                           |
| `SKIPPED_LEAD_RETENTION_DAYS`  |          No | `14`                    | Retention for skipped leads                                   |
| `SEEN_RETENTION_DAYS`          |          No | `14`                    | URL dedupe retention                                          |
| `USAGE_RETENTION_DAYS`         |          No | `60`                    | Enrichment usage retention                                    |
| `DB_SIZE_LIMIT_MB`             |          No | `450`                   | `/stats` warning threshold is 80% of this limit               |
| `FEED_FAILURE_ALERT_THRESHOLD` |          No | `3`                     | Alert when a feed reaches this many consecutive failures      |
| `PORT`                         |          No | `3000`                  | Health endpoint port                                          |
| `LOG_LEVEL`                    |          No | `info`                  | Pino log level                                                |

Configuration is validated with Zod before startup. At least one of `GEMINI_API_KEY` or `GROQ_API_KEY` is required. When both are configured, Gemini is tried first by default and Groq is used if Gemini fails; set `LEAD_EXTRACTOR_PRIMARY=groq` to reverse the order. The fallback runs only for providers whose keys are configured. Anthropic is no longer used. Do not commit `.env` or put secrets in container images.

The extractor uses Google's official [Gemini API `generateContent` endpoint](https://ai.google.dev/api/generate-content) with JSON response mode, and Groq's official [OpenAI-compatible Chat Completions endpoint](https://console.groq.com/docs/api-reference#chat-create) with JSON object mode. Default Gemini model `gemini-3.5-flash-lite` currently lists free input/output tokens on the [Gemini pricing page](https://ai.google.dev/gemini-api/docs/pricing); free-tier quotas and model access can change, so check Google AI Studio. Google's free tier states submitted content may be used to improve its products.

Groq offers a **$0 Free plan** for building and testing, with rate limits; see its [plan details](https://console.groq.com/settings/billing/plans) and [current limits](https://console.groq.com/docs/rate-limits). The Developer plan is pay-per-token and the default Groq model has published token prices. To avoid charges, stay on Groq's Free plan and do not enable paid billing; when a provider reaches its free quota the other configured provider is tried, and extraction fails clearly if both are unavailable. Seedwatch does not switch plans or enable billing.

Apollo integration follows the official [authentication guide](https://docs.apollo.io/reference/authentication) and [People Enrichment API](https://docs.apollo.io/reference/people-enrichment). Create a scoped API key with access to the people enrichment endpoint (`api/v1/people/match`). Apollo notes that free-account API access can have eligibility requirements. The adapter sends the founder's name with the extracted company domain when available, otherwise the company name. It uses `x-api-key` and explicitly disables phone and personal-email reveals.

The configured daily cap limits **API lookup requests**, not Apollo credits. Apollo documents people enrichment as consuming 1–9 credits per person when qualifying data is returned (without waterfall enrichment); a returned mobile number can add 8 credits. Seedwatch never requests phone data or enables waterfall. Check [Apollo pricing and credits](https://docs.apollo.io/docs/api-pricing) and your own plan because credit rules vary. `/stats` reports lookup requests, not credits actually charged. Existing Hunter usage rows remain historical and are not counted against the Apollo cap. Apollo `429` responses are deferred using the documented `Retry-After` header (or its documented retry suggestion); `403` responses are logged with a reminder to check key scope/plan.

## Feed sources and HTTP 403s

The `403 Forbidden` errors in the Render logs came from the FinSMEs and EU-Startups feed servers. That is an upstream publisher denial, not a Neon/Supabase, database-password, or Seedwatch authentication error. The endpoints also returned 403 during source research on 2026-12-06. Changing the User-Agent to pretend to be a browser would not be an appropriate or reliable fix; those two feeds have been removed from the default list. A 403 is reported with a source-specific explanation and is not retried, while other feeds continue polling.

The default list now includes the public [YC OSS API](https://github.com/yc-oss/api) daily company-change dataset, the [TechCrunch Venture RSS](https://techcrunch.com/category/venture/feed/), [Crunchbase News RSS](https://news.crunchbase.com/feed/), [Tech.eu RSS](https://tech.eu/feed/), [Sifted RSS](https://sifted.eu/feed), [TechCabal RSS](https://techcabal.com/feed/), the funding-specific [Startup Daily RSS](https://www.startupdaily.net/topic/funding/feed/) (Australia/New Zealand) and [UKTN Funding RSS](https://www.uktech.news/funding/feed), [YC Blog RSS](https://www.ycombinator.com/blog/feed), and crypto/Web3 news RSS from [CoinDesk](https://www.coindesk.com/arc/outboundfeeds/rss/), [Cointelegraph](https://cointelegraph.com/rss), [Decrypt](https://decrypt.co/feed), [The Block](https://www.theblock.co/rss.xml), and [Blockworks](https://blockworks.com/feed). YC additions are stored as `yc_company` discoveries with their batch, not mislabeled as funding rounds; they bypass article extraction and contact enrichment because the dataset does not provide round or founder data. RSS funding articles continue through the existing seed filter, AI extraction, optional Apollo enrichment, deduplication, and Telegram notification flow. The crypto outlets cover a broad mix of industry news; the same seed/pre-seed funding filter is applied to them, with crypto, Web3, blockchain, and DeFi included as relevance signals. Feed access can differ from Render's network and change over time.

SEC EDGAR Form D search is an optional supporting signal. Set `SEC_ENABLED=true` and provide `SEC_CONTACT_EMAIL` before enabling it. SEC requests identify themselves as `YC-Pipeline/1.0 (<email>)`; do not use a placeholder. The adapter resolves each result against the official company submissions metadata and preserves both the filing detail (`index.html`) and exact primary-document URLs. Form D is not treated as a confirmed funding announcement.

YC's public company directory is available through the community-maintained [YC OSS API](https://github.com/yc-oss/api). Seedwatch consumes the daily additions endpoint, not YC's internal search service. Company profiles are a separate discovery type, not evidence of a recent financing event. The YC blog feed may contain founder and hiring stories, but it is not dedicated to funding announcements.

The platforms you mentioned are not equivalent funding sources. [DefiLlama Raises](https://defillama.com/raises) is a strong, structured crypto-round database, but its official API documentation identifies the Raises API as Pro-only; DefiLlama documents its Pro API at **$300/month**. [CryptoRank's Funding Rounds Feed](https://docs.cryptorank.io/api-reference/funding-rounds/funding-rounds-feed) is also directly relevant, but requires its Pro plan (**$475/month** in the published plan table). I have not added either paid API or enabled any subscription. [CoinGecko's News API](https://docs.coingecko.com/reference/news) is crypto news rather than a funding-round database and is restricted to Analyst plans and above. Coinbase's [blog](https://www.coinbase.com/blog) is primarily Coinbase's own product/company announcements, not a broad startup-round feed. CoinMarketCap's [headlines page](https://coinmarketcap.com/headlines/news/) aggregates broad crypto headlines; I did not find a funding-specific public feed there suitable for this poller. Funding-specific RSS sources are preferred here because they fit the existing no-API-key feed adapter.

Set `FEED_URLS` in Render to a comma-separated list of feed URLs to customize the sources. Start with one or two sources, check `/stats` and the feed-failure alerts after deployment, then add more. A feed's first successful poll seeds its current items rather than sending old articles. Google News RSS was evaluated but not included: its feed response restricts use to personal, non-commercial feed readers and expressly prohibits other use.

## Telegram

Create a bot with @BotFather, message it, and find your numeric chat ID (for example via the Bot API `getUpdates`). Set the bot token and chat ID in `.env`; a comma-separated allowlist can include multiple private chats or groups.

Lead cards offer **Contacted**, **Replied**, **Skip**, and **Copy emails**. “Copy emails” sends a plain-text list that can be copied manually (Telegram bots cannot write to a user's clipboard). Commands: `/start`, `/today`, `/pending`, `/stats`, `/pause`, and `/resume`.

## Sample article

`npm run sample` calls the configured Gemini/Groq extractor on a fixed sample article and prints normalized facts. It does not save a lead, call Apollo, or send a Telegram message. Provider quotas may apply.

## Add a feed or provider

- Add RSS URLs to `DEFAULT_FEEDS` in `src/config/constants.ts`; feed retrieval has a per-request timeout and retry/backoff, and each source is isolated from other failures.
- Implement `FeedSourceAdapter`, `LeadExtractor`, `EmailProvider`, or `Notifier` from `src/providers/interfaces.ts`, then wire the adapter into the composite source in `src/main.ts`.
- Keep provider-specific HTTP, response parsing, and error handling inside that adapter; test fallback/business rules as pure functions.

## Data retention and behavior

- Seen URL hashes expire after 14 days by default.
- `new` leads older than 45 days and `skipped` leads older than 14 days are removed in bounded batches; contacts cascade with their lead.
- `contacted` and `replied` leads are retained as outreach history.
- Duplicate companies are matched by normalized name or domain and suppressed for 14 days.
- Each feed's first successful poll only seeds its seen-item rows, preserving the prototype's no-first-run-flood behavior even when another feed is temporarily failing.
- Apollo lookup requests are reserved persistently before enrichment and capped per UTC day. Apollo's `verified` email status is shown as valid; statuses it does not confirm remain unknown. This integration does not call Apollo's separate beta email-validation endpoint, which can incur an additional credit and runs asynchronously. If Apollo returns no email (or a scoped-key denial), a DNS-checked pattern guess can be used and is always marked unverified. A `429` defers further lookups until the returned retry window.

## Development checks

```sh
npm run typecheck
npm run lint
npm test
npm run format:check
```

GitHub Actions runs typecheck, lint, and tests. Tests mock external providers and cover the seed filter, dedupe boundaries, extractor normalization and provider fallback, Apollo enrichment/fallback behavior, and cleanup retention.

## Known gaps and next features

- The process-local pause and last-poll timestamp reset on restart; feed consecutive-failure state and Apollo lookup-budget/cooldown state persist.
- Lead delivery currently happens directly after persistence rather than through a transactional outbox; a Telegram outage can delay notification until the lead is found via `/today` or `/pending`.
- The runtime image has no production dependency advisories (`npm audit --omit=dev --omit=optional`); the full development/migration dependency tree still reports high advisories through Prisma 6's CLI config dependencies. A major Prisma upgrade is needed to remove those without untested overrides.
- No interactive editing of notes, amount, founders, or domain is implemented.
- Candidate follow-ups: SEC EDGAR Form D, Hacker News “Who is hiring”, Google Alerts RSS, a web dashboard, database-backed pause/last-poll state, and a transactional notification outbox.
