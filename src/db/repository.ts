import { createHash } from "node:crypto";
import { OutreachStatus } from "@prisma/client";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { Contact } from "../core/types.js";
import { COMPANY_DEDUPE_DAYS } from "../config/constants.js";
import { normalizeCompanyName, normalizeDomain } from "../core/dedupe.js";
import type { SeedwatchStore } from "./ports.js";
import type { LeadSummary, PersistLeadInput, PersistLeadResult } from "./types.js";

export type { LeadSummary, PersistLeadInput, PersistLeadResult } from "./types.js";

const toContact = (contact: {
  name: string;
  title: string | null;
  email: string;
  emailStatus: string;
  score: number | null;
  source: string;
}): Contact => ({
  name: contact.name,
  title: contact.title,
  email: contact.email,
  status: contact.emailStatus as Contact["status"],
  score: contact.score,
  source: contact.source as Contact["source"],
});

function toSummary(
  lead: Prisma.LeadGetPayload<{ include: { company: true; contacts: true } }>,
): LeadSummary {
  return {
    id: lead.id,
    kind: lead.kind,
    batch: lead.batch,
    company: lead.company.name,
    amount: lead.amount,
    roundType: lead.roundType,
    whatItDoes: lead.whatItDoes,
    investors: lead.investors,
    hiringSignal: lead.hiringSignal,
    remoteFriendly: lead.remoteFriendly,
    sourceName: lead.sourceName,
    sourceUrl: lead.sourceUrl,
    filingDetailUrl: lead.filingDetailUrl,
    primaryDocumentUrl: lead.primaryDocumentUrl,
    contacts: lead.contacts.map(toContact),
    createdAt: lead.createdAt,
    industry: lead.company.industry,
    location: lead.company.location,
  };
}

export class SeedwatchRepository implements SeedwatchStore {
  constructor(private readonly db: PrismaClient) {}

  async isSeen(url: string): Promise<boolean> {
    const urlHash = createHash("sha256").update(url).digest("hex");
    return (
      (await this.db.seenItem.findUnique({ where: { urlHash }, select: { urlHash: true } })) !==
      null
    );
  }

  async markSeen(url: string, source: string): Promise<void> {
    const urlHash = createHash("sha256").update(url).digest("hex");
    await this.db.seenItem.createMany({
      data: [{ urlHash, url, source }],
      skipDuplicates: true,
    });
  }

  async saveLead(input: PersistLeadInput, now = new Date()): Promise<PersistLeadResult> {
    const name = input.lead.company?.trim();
    if (!name) return { duplicate: false, notification: null };
    const normalizedName = normalizeCompanyName(name);
    const domain = normalizeDomain(input.lead.domain);
    if (!normalizedName) return { duplicate: false, notification: null };
    const dedupeSince = new Date(now.getTime() - COMPANY_DEDUPE_DAYS * 24 * 60 * 60 * 1000);

    return this.db.$transaction(
      async (tx) => {
        const lockKeys = [normalizedName, ...(domain ? [`domain:${domain}`] : [])].sort();
        for (const lockKey of lockKeys) {
          await tx.$queryRaw<Array<{ locked: number }>>`
            WITH advisory_lock AS MATERIALIZED (
              SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
            )
            SELECT 1 AS locked FROM advisory_lock
          `;
        }
        const company = await tx.company.findFirst({
          where: {
            OR: [{ normalizedName }, ...(domain ? [{ domain }] : [])],
          },
        });
        const resolvedCompany = company
          ? await tx.company.update({
              where: { id: company.id },
              data: {
                name: company.name || name,
                ...(company.domain === null && domain ? { domain } : {}),
                ...(input.lead.website ? { website: input.lead.website } : {}),
                ...(input.lead.industry ? { industry: input.lead.industry } : {}),
                ...(input.lead.location ? { location: input.lead.location } : {}),
                ...(input.lead.providerId ? { providerId: input.lead.providerId } : {}),
              },
            })
          : await tx.company.create({
              data: {
                name,
                normalizedName,
                domain,
                website: input.lead.website ?? null,
                industry: input.lead.industry ?? null,
                location: input.lead.location ?? null,
                providerId: input.lead.providerId ?? null,
              },
            });

        const recent = await tx.lead.findFirst({
          where: { companyId: resolvedCompany.id, createdAt: { gte: dedupeSince } },
          select: { id: true },
        });
        if (recent) return { duplicate: true, notification: null };

        const lead = await tx.lead.create({
          data: {
            kind: input.kind,
            batch: input.batch,
            companyId: resolvedCompany.id,
            amount: input.lead.amount,
            roundType: input.lead.roundType,
            whatItDoes: input.lead.whatItDoes,
            investors: input.lead.investors,
            hiringSignal: input.lead.hiringSignal,
            remoteFriendly: input.lead.remoteFriendly,
            techHints: input.lead.techHints,
            sourceUrl: input.sourceUrl,
            filingDetailUrl: input.filingDetailUrl ?? null,
            primaryDocumentUrl: input.primaryDocumentUrl ?? null,
            sourceName: input.sourceName,
            createdAt: now,
            contacts: {
              createMany: {
                data: input.contacts.map((contact) => ({
                  name: contact.name,
                  title: contact.title,
                  email: contact.email.trim().toLowerCase(),
                  emailStatus: contact.status,
                  score: contact.score,
                  source: contact.source,
                })),
                skipDuplicates: true,
              },
            },
          },
          include: { company: true, contacts: true },
        });
        if (input.provenance) {
          await tx.sourceRecord.createMany({
            data: [
              {
                companyId: resolvedCompany.id,
                provider: input.provenance.provider,
                externalId: input.provenance.externalId,
                sourceUrl: input.sourceUrl,
                sourceName: input.sourceName,
                contentHash: input.provenance.contentHash,
                payload: input.provenance.payload as Prisma.InputJsonValue,
              },
            ],
            skipDuplicates: true,
          });
        }
        const summary = toSummary(lead);
        return {
          duplicate: false,
          notification: { ...summary, score: input.score },
        };
      },
      { timeout: 15_000 },
    );
  }

  async listLeads(kind: "today" | "pending", now = new Date()): Promise<LeadSummary[]> {
    const where: Prisma.LeadWhereInput =
      kind === "today"
        ? { createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } }
        : { outreachStatus: OutreachStatus.new };
    const rows = await this.db.lead.findMany({
      where,
      include: { company: true, contacts: true },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    return rows.map(toSummary);
  }

  async updateOutreachStatus(id: string, status: OutreachStatus): Promise<boolean> {
    const result = await this.db.lead.updateMany({
      where: { id },
      data: { outreachStatus: status },
    });
    return result.count > 0;
  }

  async getLead(id: string): Promise<LeadSummary | null> {
    const lead = await this.db.lead.findUnique({
      where: { id },
      include: { company: true, contacts: true },
    });
    return lead ? toSummary(lead) : null;
  }

  async statistics(now = new Date()) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const [newCount, contactedCount, repliedCount, skippedCount, usage, size] = await Promise.all([
      this.db.lead.count({ where: { outreachStatus: OutreachStatus.new } }),
      this.db.lead.count({ where: { outreachStatus: OutreachStatus.contacted } }),
      this.db.lead.count({ where: { outreachStatus: OutreachStatus.replied } }),
      this.db.lead.count({ where: { outreachStatus: OutreachStatus.skipped } }),
      this.db.enrichmentUsage.findMany({
        where: { day, provider: "apollo" },
        select: { requestsUsed: true },
      }),
      this.db.$queryRaw<Array<{ size_bytes: bigint }>>`
        SELECT pg_database_size(current_database()) AS size_bytes
      `,
    ]);
    return {
      newCount,
      contactedCount,
      repliedCount,
      skippedCount,
      apolloRequestsToday: usage.reduce((sum, item) => sum + item.requestsUsed, 0),
      databaseBytes: Number(size[0]?.size_bytes ?? 0n),
    };
  }

  async feedStates() {
    return this.db.feedState.findMany({ orderBy: { url: "asc" } });
  }

  async recordFeedSuccess(url: string, sourceName: string): Promise<boolean> {
    const previous = await this.db.feedState.findUnique({
      where: { url },
      select: { baselineComplete: true },
    });
    await this.db.feedState.upsert({
      where: { url },
      create: {
        url,
        sourceName,
        baselineComplete: false,
        consecutiveFails: 0,
        lastSuccessAt: new Date(),
        lastError: null,
        errorClass: null,
      },
      update: {
        sourceName,
        consecutiveFails: 0,
        lastSuccessAt: new Date(),
        lastError: null,
        errorClass: null,
      },
    });
    return previous?.baselineComplete ?? false;
  }

  async completeFeedBaseline(url: string): Promise<void> {
    await this.db.feedState.update({
      where: { url },
      data: { baselineComplete: true },
    });
  }

  async recordFeedFailure(
    url: string,
    sourceName: string,
    error: string,
    errorClass = "unknown",
  ): Promise<number> {
    const existing = await this.db.feedState.findUnique({
      where: { url },
      select: { consecutiveFails: true },
    });
    const consecutiveFails = (existing?.consecutiveFails ?? 0) + 1;
    await this.db.feedState.upsert({
      where: { url },
      create: {
        url,
        sourceName,
        consecutiveFails,
        lastFailureAt: new Date(),
        lastError: error,
        errorClass,
      },
      update: {
        sourceName,
        consecutiveFails,
        lastFailureAt: new Date(),
        lastError: error,
        errorClass,
      },
    });
    return consecutiveFails;
  }

  async reserveApolloRequest(maxPerDay: number, now = new Date()): Promise<boolean> {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const reserved = await this.db.$queryRaw<Array<{ requests_used: number }>>`
      INSERT INTO enrichment_usage (day, provider, requests_used)
      SELECT ${day}::date, 'apollo', 1
      WHERE NOT EXISTS (
        SELECT 1 FROM enrichment_usage
        WHERE provider = 'apollo' AND blocked_until > NOW()
      )
      ON CONFLICT (day, provider) DO UPDATE
      SET requests_used = enrichment_usage.requests_used + 1
      WHERE enrichment_usage.requests_used < ${maxPerDay}
        AND (enrichment_usage.blocked_until IS NULL OR enrichment_usage.blocked_until <= NOW())
      RETURNING requests_used
    `;
    return reserved.length > 0;
  }

  async deferApolloUntil(retryAfterSeconds: number, now = new Date()): Promise<void> {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const blockedUntil = new Date(now.getTime() + retryAfterSeconds * 1000);
    await this.db.enrichmentUsage.upsert({
      where: { day_provider: { day, provider: "apollo" } },
      create: { day, provider: "apollo", blockedUntil },
      update: { blockedUntil },
    });
  }

  async deleteSeenBatch(before: Date, take: number): Promise<number> {
    const rows = await this.db.seenItem.findMany({
      where: { firstSeenAt: { lt: before } },
      select: { urlHash: true },
      take,
    });
    if (!rows.length) return 0;
    return (
      await this.db.seenItem.deleteMany({
        where: { urlHash: { in: rows.map((row) => row.urlHash) } },
      })
    ).count;
  }

  async deleteLeadsBatch(status: OutreachStatus, before: Date, take: number): Promise<number> {
    const rows = await this.db.lead.findMany({
      where: { outreachStatus: status, createdAt: { lt: before } },
      select: { id: true },
      take,
    });
    if (!rows.length) return 0;
    return (await this.db.lead.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } }))
      .count;
  }

  async deleteUsageBatch(before: Date, take: number): Promise<number> {
    const rows = await this.db.enrichmentUsage.findMany({
      where: { day: { lt: before } },
      select: { day: true, provider: true },
      take,
    });
    if (!rows.length) return 0;
    return (
      await this.db.enrichmentUsage.deleteMany({
        where: { OR: rows.map((row) => ({ day: row.day, provider: row.provider })) },
      })
    ).count;
  }

  async tryAcquireCleanupLock(): Promise<boolean> {
    const lock = await this.db.$queryRaw<Array<{ name: string }>>`
      INSERT INTO job_locks (name, lease_until)
      VALUES ('cleanup', NOW() + INTERVAL '1 hour')
      ON CONFLICT (name) DO UPDATE
      SET lease_until = NOW() + INTERVAL '1 hour'
      WHERE job_locks.lease_until <= NOW()
      RETURNING name
    `;
    return lock.length > 0;
  }

  async releaseCleanupLock(): Promise<void> {
    await this.db.jobLock.updateMany({
      where: { name: "cleanup" },
      data: { leaseUntil: new Date(0) },
    });
  }
}
