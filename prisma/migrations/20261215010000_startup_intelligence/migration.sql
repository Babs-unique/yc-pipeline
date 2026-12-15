ALTER TABLE "companies"
ADD COLUMN "website" TEXT,
ADD COLUMN "description" TEXT,
ADD COLUMN "industry" TEXT,
ADD COLUMN "location" TEXT,
ADD COLUMN "founded_at" TIMESTAMPTZ(6),
ADD COLUMN "yc_batch" TEXT,
ADD COLUMN "stage" TEXT,
ADD COLUMN "provider_id" TEXT,
ADD COLUMN "last_discovered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "last_updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "companies_provider_id_key" ON "companies"("provider_id");

ALTER TYPE "LeadKind" ADD VALUE IF NOT EXISTS 'startup';
ALTER TYPE "LeadKind" ADD VALUE IF NOT EXISTS 'crypto';
ALTER TYPE "LeadKind" ADD VALUE IF NOT EXISTS 'sec_filing';
ALTER TYPE "LeadKind" ADD VALUE IF NOT EXISTS 'hiring';

ALTER TABLE "feed_state" ADD COLUMN "error_class" TEXT;

CREATE TYPE "OpportunityKind" AS ENUM (
  'actively_hiring',
  'potentially_expanding',
  'early_relationship',
  'insufficient_information'
);

CREATE TYPE "NotificationStatus" AS ENUM ('pending', 'sent', 'failed');
CREATE TYPE "DraftStatus" AS ENUM ('draft', 'approved', 'rejected', 'sent');

CREATE TABLE "source_records" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "provider" TEXT NOT NULL,
  "external_id" TEXT,
  "source_url" TEXT NOT NULL,
  "source_name" TEXT NOT NULL,
  "content_hash" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "discovered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "source_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "source_records_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "source_records_provider_external_id_key"
  ON "source_records"("provider", "external_id");
CREATE UNIQUE INDEX "source_records_provider_content_hash_key"
  ON "source_records"("provider", "content_hash");
CREATE INDEX "source_records_company_id_discovered_at_idx"
  ON "source_records"("company_id", "discovered_at");

CREATE TABLE "funding_events" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "stage" TEXT,
  "amount" TEXT,
  "currency" TEXT,
  "announced_at" TIMESTAMPTZ(6),
  "source_url" TEXT NOT NULL,
  "source_name" TEXT NOT NULL,
  "source_record_id" TEXT,
  "confirmed" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "funding_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_events_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "funding_events_company_id_announced_at_idx"
  ON "funding_events"("company_id", "announced_at");

CREATE TABLE "hiring_openings" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "location" TEXT,
  "remote" BOOLEAN NOT NULL DEFAULT false,
  "url" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "source_external_id" TEXT,
  "opened_at" TIMESTAMPTZ(6),
  "closed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hiring_openings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hiring_openings_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "hiring_openings_source_source_external_id_key"
  ON "hiring_openings"("source", "source_external_id");
CREATE INDEX "hiring_openings_company_id_closed_at_idx"
  ON "hiring_openings"("company_id", "closed_at");

CREATE TABLE "opportunity_assessments" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "kind" "OpportunityKind" NOT NULL,
  "score" INTEGER NOT NULL,
  "factors" JSONB NOT NULL,
  "evidence" JSONB NOT NULL,
  "explanation" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "opportunity_assessments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "opportunity_assessments_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "opportunity_assessments_company_id_key"
  ON "opportunity_assessments"("company_id");

CREATE TABLE "outreach_drafts" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "intention" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "evidence_urls" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "status" "DraftStatus" NOT NULL DEFAULT 'draft',
  "model" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "outreach_drafts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "outreach_drafts_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "outreach_drafts_company_id_status_idx"
  ON "outreach_drafts"("company_id", "status");

CREATE TABLE "notification_outbox" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "chat_id" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "status" "NotificationStatus" NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sent_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_outbox_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "notification_outbox_status_available_at_idx"
  ON "notification_outbox"("status", "available_at");
