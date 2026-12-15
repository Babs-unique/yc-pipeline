CREATE TYPE "LeadKind" AS ENUM ('funding', 'yc_company');

ALTER TABLE "leads"
ADD COLUMN "kind" "LeadKind" NOT NULL DEFAULT 'funding',
ADD COLUMN "batch" TEXT;
