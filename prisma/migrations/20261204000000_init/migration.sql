-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "OutreachStatus" AS ENUM ('new', 'contacted', 'replied', 'skipped');

-- CreateTable
CREATE TABLE "seen_items" (
    "url_hash" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seen_items_pkey" PRIMARY KEY ("url_hash")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT,
    "normalized_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "amount" TEXT,
    "round_type" TEXT,
    "what_it_does" TEXT,
    "investors" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hiring_signal" TEXT,
    "remote_friendly" BOOLEAN,
    "tech_hints" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source_url" TEXT NOT NULL,
    "source_name" TEXT NOT NULL DEFAULT '',
    "outreach_status" "OutreachStatus" NOT NULL DEFAULT 'new',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contacts" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "email" TEXT NOT NULL,
    "email_status" TEXT NOT NULL,
    "score" INTEGER,
    "source" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrichment_usage" (
    "day" DATE NOT NULL,
    "provider" TEXT NOT NULL,
    "credits_used" INTEGER NOT NULL DEFAULT 0,
    "blocked_until" TIMESTAMPTZ(6),

    CONSTRAINT "enrichment_usage_pkey" PRIMARY KEY ("day","provider")
);

-- CreateTable
CREATE TABLE "feed_state" (
    "url" TEXT NOT NULL,
    "source_name" TEXT NOT NULL DEFAULT '',
    "baseline_complete" BOOLEAN NOT NULL DEFAULT false,
    "consecutive_fails" INTEGER NOT NULL DEFAULT 0,
    "last_success_at" TIMESTAMPTZ(6),
    "last_failure_at" TIMESTAMPTZ(6),
    "last_error" TEXT,

    CONSTRAINT "feed_state_pkey" PRIMARY KEY ("url")
);

-- CreateTable
CREATE TABLE "job_locks" (
    "name" TEXT NOT NULL,
    "lease_until" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "job_locks_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "seen_items_first_seen_at_idx" ON "seen_items"("first_seen_at");

-- CreateIndex
CREATE UNIQUE INDEX "companies_domain_key" ON "companies"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "companies_normalized_name_key" ON "companies"("normalized_name");

-- CreateIndex
CREATE INDEX "leads_created_at_idx" ON "leads"("created_at");

-- CreateIndex
CREATE INDEX "leads_outreach_status_created_at_idx" ON "leads"("outreach_status", "created_at");

-- CreateIndex
CREATE INDEX "leads_company_id_created_at_idx" ON "leads"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "contacts_lead_id_idx" ON "contacts"("lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_lead_id_email_key" ON "contacts"("lead_id", "email");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
