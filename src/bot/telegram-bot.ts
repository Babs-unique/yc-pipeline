import { autoRetry } from "@grammyjs/auto-retry";
import { Bot, InlineKeyboard } from "grammy";
import { OutreachStatus } from "@prisma/client";
import type { AppConfig } from "../config/env.js";
import type { LeadNotification } from "../core/types.js";
import type { BotStore } from "../db/ports.js";
import type { LeadSummary } from "../db/types.js";
import type { Notifier } from "../providers/interfaces.js";

export interface PollControl {
  pause(): void;
  resume(): void;
  isPaused(): boolean;
}

export interface BotStats {
  lastPollAt: Date | null;
}

const EMAIL_ICON: Record<string, string> = {
  valid: "✅",
  accept_all: "🟡",
  guess: "❓",
};

function truncate(text: string, limit = 3900): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 18)}\n… (truncated)`;
}

export function formatLeadText(lead: LeadNotification | LeadSummary): string {
  const lines = [
    lead.kind === "yc_company"
      ? `YC company${lead.batch ? ` · ${lead.batch}` : ""}: ${lead.company}`
      : `${"score" in lead ? lead.score : ""} ${lead.company} raised ${lead.amount ?? lead.roundType ?? "a seed round"}`.trim(),
    lead.whatItDoes,
    "industry" in lead && lead.industry ? `Industry: ${lead.industry}` : null,
    "location" in lead && lead.location ? `Location: ${lead.location}` : null,
    lead.investors.length ? `Investors: ${lead.investors.join(", ")}` : null,
    lead.hiringSignal ? `Hiring hint: ${lead.hiringSignal}` : null,
    lead.remoteFriendly ? "Remote-friendly" : null,
    "",
    lead.contacts.length
      ? lead.contacts
          .map(
            (contact) =>
              `${EMAIL_ICON[contact.status] ?? "•"} ${contact.name || "?"}${contact.title ? ` (${contact.title})` : ""}: ${contact.email}`,
          )
          .join("\n")
      : "No emails found yet",
    "",
    lead.sourceName === "SEC EDGAR" && "filingDetailUrl" in lead && lead.filingDetailUrl
      ? `SEC filing: ${lead.filingDetailUrl}`
      : `${lead.sourceName} ${lead.sourceUrl}`.trim(),
    lead.sourceName === "SEC EDGAR" && lead.primaryDocumentUrl
      ? `Primary document: ${lead.primaryDocumentUrl}`
      : null,
  ];
  return truncate(lines.filter((line): line is string => line !== null).join("\n"));
}

function keyboard(leadId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("Contacted", `status:contacted:${leadId}`)
    .text("Replied", `status:replied:${leadId}`)
    .row()
    .text("Skip", `status:skipped:${leadId}`)
    .text("Copy emails", `emails:${leadId}`);
}

export class TelegramBot implements Notifier {
  private readonly bot: Bot;
  private readonly allowedChats: Set<string>;

  constructor(
    config: Pick<
      AppConfig,
      "TELEGRAM_BOT_TOKEN" | "TELEGRAM_ALLOWED_CHAT_IDS" | "DB_SIZE_LIMIT_MB"
    >,
    private readonly repository: BotStore,
    private readonly pollControl: PollControl,
    private readonly stats: BotStats,
    private readonly logger: { error: (fields: object, message: string) => void },
  ) {
    this.bot = new Bot(config.TELEGRAM_BOT_TOKEN);
    this.bot.api.config.use(autoRetry());
    this.allowedChats = new Set(config.TELEGRAM_ALLOWED_CHAT_IDS);

    this.bot.use(async (ctx, next) => {
      const chatId = ctx.chat?.id ?? ctx.callbackQuery?.message?.chat.id;
      if (chatId === undefined || !this.allowedChats.has(String(chatId))) return;
      await next();
    });

    this.bot.command("start", async (ctx) => {
      await ctx.reply(
        "YC Pipeline is running. Use /discover, /yc, /funded, /crypto, /recent, /hiring, /opportunities, /digest, /today, /pending, /stats, /settings, /pause, or /resume.",
      );
    });
    this.bot.command("discover", async (ctx) => {
      await this.sendFiltered(ctx, "today", "Discoveries", () => true);
    });
    this.bot.command("yc", async (ctx) => {
      await this.sendFiltered(ctx, "today", "YC discoveries", (lead) => lead.kind === "yc_company");
    });
    this.bot.command("funded", async (ctx) => {
      await this.sendFiltered(
        ctx,
        "today",
        "Funding discoveries",
        (lead) => lead.kind === "funding" || lead.kind === "sec_filing",
      );
    });
    this.bot.command("crypto", async (ctx) => {
      await this.sendFiltered(
        ctx,
        "today",
        "Crypto and Web3 discoveries",
        (lead) => lead.kind === "crypto",
      );
    });
    this.bot.command("recent", async (ctx) => {
      await this.sendFiltered(ctx, "today", "Recent discoveries", () => true);
    });
    this.bot.command("hiring", async (ctx) => {
      await this.sendFiltered(
        ctx,
        "pending",
        "Verified and inferred hiring signals",
        (lead) => lead.kind === "hiring" || Boolean(lead.hiringSignal),
      );
    });
    this.bot.command("opportunities", async (ctx) => {
      await this.sendFiltered(
        ctx,
        "pending",
        "Potential opportunities",
        (lead) => lead.kind === "hiring" || lead.kind === "yc_company" || lead.kind === "funding",
      );
    });
    this.bot.command("digest", async (ctx) => {
      const leads = await this.repository.listLeads("today");
      const counts = {
        yc: leads.filter((lead) => lead.kind === "yc_company").length,
        funded: leads.filter((lead) => lead.kind === "funding" || lead.kind === "sec_filing")
          .length,
        crypto: leads.filter((lead) => lead.kind === "crypto").length,
        hiring: leads.filter((lead) => lead.kind === "hiring").length,
      };
      await ctx.reply(
        `YC Pipeline daily digest\nYC: ${counts.yc}\nFunding: ${counts.funded}\nCrypto: ${counts.crypto}\nHiring: ${counts.hiring}\nTotal: ${leads.length}`,
      );
    });
    this.bot.command("settings", async (ctx) => {
      await ctx.reply(
        `Polling: ${this.pollControl.isPaused() ? "paused" : "active"}\nUse /pause or /resume to control ingestion.`,
      );
    });
    this.bot.command("today", async (ctx) => {
      await this.sendList(ctx, "today", "Leads found in the last 24 hours");
    });
    this.bot.command("pending", async (ctx) => {
      await this.sendList(ctx, "pending", "Pending leads");
    });
    this.bot.command("stats", async (ctx) => {
      const stats = await this.repository.statistics();
      const feeds = await this.repository.feedStates();
      const failing = feeds.filter((feed) => feed.consecutiveFails > 0);
      const dbMb = stats.databaseBytes / (1024 * 1024);
      const overLimit = dbMb >= config.DB_SIZE_LIMIT_MB * 0.8;
      const feedSummary = failing.length
        ? failing
            .map((feed) => `${feed.sourceName || feed.url}: ${feed.consecutiveFails}`)
            .join("\n")
        : "None";
      await ctx.reply(
        [
          "Seedwatch stats",
          `New: ${stats.newCount} | Contacted: ${stats.contactedCount} | Replied: ${stats.repliedCount} | Skipped: ${stats.skippedCount}`,
          `Apollo enrichment requests used today: ${stats.apolloRequestsToday}`,
          `Database: ${dbMb.toFixed(1)} MB / ${config.DB_SIZE_LIMIT_MB} MB${overLimit ? " ⚠️ nearing limit" : ""}`,
          `Last poll: ${this.stats.lastPollAt?.toISOString() ?? "not run yet"}`,
          `Feeds failing: ${failing.length}\n${feedSummary}`,
          `Polling: ${this.pollControl.isPaused() ? "paused" : "active"}`,
        ].join("\n"),
      );
    });
    this.bot.command("pause", async (ctx) => {
      this.pollControl.pause();
      await ctx.reply("Polling paused. Cleanup and the bot remain active.");
    });
    this.bot.command("resume", async (ctx) => {
      this.pollControl.resume();
      await ctx.reply("Polling resumed.");
    });
    this.bot.callbackQuery(/^status:(contacted|replied|skipped):([0-9a-f-]+)$/i, async (ctx) => {
      const match = ctx.match;
      const action = match[1];
      const leadId = match[2];
      if (!action || !leadId) {
        await ctx.answerCallbackQuery({ text: "Invalid lead action" });
        return;
      }
      const status = action as "contacted" | "replied" | "skipped";
      const updated = await this.repository.updateOutreachStatus(leadId, OutreachStatus[status]);
      await ctx.answerCallbackQuery({ text: updated ? `Marked ${status}` : "Lead not found" });
    });
    this.bot.callbackQuery(/^emails:([0-9a-f-]+)$/i, async (ctx) => {
      const leadId = ctx.match[1];
      if (!leadId) {
        await ctx.answerCallbackQuery({ text: "Invalid lead ID" });
        return;
      }
      const lead = await this.repository.getLead(leadId);
      if (!lead || !lead.contacts.length) {
        await ctx.answerCallbackQuery({ text: "No email addresses to copy" });
        return;
      }
      await ctx.answerCallbackQuery({ text: "Email list sent below" });
      await ctx.reply(truncate(lead.contacts.map((contact) => contact.email).join("\n")));
    });
    this.bot.catch((error) => {
      this.logger.error(
        { err: error.error, updateId: error.ctx.update.update_id },
        "Telegram update failed",
      );
    });
  }

  async start(): Promise<void> {
    await this.bot.api.setMyCommands([
      { command: "start", description: "Show help" },
      { command: "discover", description: "Recent startup discoveries" },
      { command: "yc", description: "Recent YC companies" },
      { command: "funded", description: "Funding announcements" },
      { command: "crypto", description: "Crypto and Web3 discoveries" },
      { command: "recent", description: "Last 24 hours" },
      { command: "hiring", description: "Verified and inferred hiring signals" },
      { command: "opportunities", description: "Potential opportunities" },
      { command: "digest", description: "Daily discovery summary" },
      { command: "settings", description: "Polling settings" },
      { command: "today", description: "Leads from the last 24 hours" },
      { command: "pending", description: "Leads still marked new" },
      { command: "stats", description: "Pipeline, feed, credit and database stats" },
      { command: "pause", description: "Pause feed polling" },
      { command: "resume", description: "Resume feed polling" },
    ]);
    void this.bot.start().catch((error: unknown) => {
      this.logger.error({ err: error }, "Telegram polling stopped unexpectedly");
    });
  }

  async stop(): Promise<void> {
    await this.bot.stop();
  }

  async sendLead(lead: LeadNotification): Promise<void> {
    for (const chatId of this.allowedChats) {
      await this.bot.api.sendMessage(chatId, formatLeadText(lead), {
        reply_markup: keyboard(lead.id),
      });
    }
  }

  async sendAlert(text: string): Promise<void> {
    for (const chatId of this.allowedChats) {
      await this.bot.api.sendMessage(chatId, truncate(text));
    }
  }

  private async sendList(
    ctx: { reply: (text: string, options?: { reply_markup?: InlineKeyboard }) => Promise<unknown> },
    kind: "today" | "pending",
    title: string,
  ): Promise<void> {
    const leads = await this.repository.listLeads(kind);
    if (!leads.length) {
      await ctx.reply(`${title}: none.`);
      return;
    }
    for (const lead of leads) {
      await ctx.reply(formatLeadText(lead), { reply_markup: keyboard(lead.id) });
    }
  }

  private async sendFiltered(
    ctx: { reply: (text: string, options?: { reply_markup?: InlineKeyboard }) => Promise<unknown> },
    kind: "today" | "pending",
    title: string,
    predicate: (lead: LeadSummary) => boolean,
  ): Promise<void> {
    const leads = (await this.repository.listLeads(kind)).filter(predicate).slice(0, 10);
    if (!leads.length) {
      await ctx.reply(`${title}: none.`);
      return;
    }
    await ctx.reply(`${title}: ${leads.length}${leads.length === 10 ? " (latest 10)" : ""}`);
    for (const lead of leads) {
      await ctx.reply(formatLeadText(lead), { reply_markup: keyboard(lead.id) });
    }
  }
}
