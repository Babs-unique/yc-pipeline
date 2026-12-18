import { parseEnv } from "./config/env.js";
import { createDatabaseClient } from "./db/client.js";
import { SeedwatchRepository } from "./db/repository.js";
import { createLogger } from "./lib/logger.js";
import { createLeadExtractor } from "./providers/fallback-lead-extractor.js";
import { ApolloEmailProvider } from "./providers/apollo-email-provider.js";
import { RssFeedSource } from "./providers/rss-parser.js";
import { CompositeFeedSource } from "./providers/composite-feed-source.js";
import { YcOssSource } from "./providers/yc-oss-source.js";
import { SecEdgarSource, SEC_FORM_D_URL } from "./providers/sec-edgar-source.js";
import { DefiLlamaSource, DEFI_LLAMA_PROTOCOLS_URL } from "./providers/defillama-source.js";
import { CareersSource } from "./providers/careers-source.js";
import type { FeedSourceAdapter } from "./providers/interfaces.js";
import { TelegramBot } from "./bot/telegram-bot.js";
import { CleanupJob } from "./jobs/cleanup.js";
import { FeedPollJob, type PollState } from "./jobs/poll-feeds.js";
import { JobScheduler } from "./jobs/scheduler.js";
import { closeHealthServer, startHealthServer } from "./health/server.js";

async function main(): Promise<void> {
  const config = parseEnv(process.env);
  const logger = createLogger(config);
  const database = createDatabaseClient();
  await database.$connect();

  const repository = new SeedwatchRepository(database);
  const pollState: PollState = { lastPollAt: null, paused: false };
  const notifier = new TelegramBot(
    config,
    repository,
    {
      pause: () => {
        pollState.paused = true;
      },
      resume: () => {
        pollState.paused = false;
      },
      isPaused: () => pollState.paused,
    },
    pollState,
    logger,
  );
  const sourceUrls = [
    ...config.FEED_URLS,
    ...(config.SEC_ENABLED ? [SEC_FORM_D_URL] : []),
    ...(config.DEFI_LLAMA_ENABLED ? [DEFI_LLAMA_PROTOCOLS_URL] : []),
    ...(config.CAREERS_URLS ?? []),
  ];
  const sourceAdapters: FeedSourceAdapter[] = [
    new YcOssSource(),
    new DefiLlamaSource(config),
    new CareersSource(config),
    new RssFeedSource(),
  ];
  if (config.SEC_ENABLED) sourceAdapters.unshift(new SecEdgarSource(config, logger));
  const pollJob = new FeedPollJob(
    config,
    new CompositeFeedSource(sourceAdapters),
    createLeadExtractor(config, logger),
    new ApolloEmailProvider(config, repository, logger),
    repository,
    notifier,
    logger,
    pollState,
    sourceUrls,
  );
  const cleanupJob = new CleanupJob(config, repository, logger);
  const scheduler = new JobScheduler(config, pollJob, cleanupJob, logger);
  const healthServer = startHealthServer(config.PORT, async () => {
    await database.$queryRaw<Array<{ one: number }>>`SELECT 1 AS one`;
  });
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Graceful shutdown started");
    await scheduler.stop();
    try {
      await pollJob.stop();
      await notifier.stop();
      await closeHealthServer(healthServer);
    } catch (error) {
      logger.error({ err: error }, "A shutdown component did not stop cleanly");
    } finally {
      await database.$disconnect();
    }
    logger.info({}, "Shutdown complete");
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  await notifier.start();
  logger.info({ port: config.PORT }, "Health endpoint listening");
  await pollJob.poll();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
