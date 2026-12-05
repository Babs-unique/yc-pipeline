ALTER TABLE "enrichment_usage"
RENAME COLUMN "credits_used" TO "requests_used";

UPDATE "enrichment_usage"
SET "provider" = 'apollo'
WHERE "provider" = 'hunter';
