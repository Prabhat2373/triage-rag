BEGIN;
ALTER TABLE website_sections ADD COLUMN IF NOT EXISTS embedding_provider text;
UPDATE website_sections SET embedding_provider = 'gemini'
WHERE embedding IS NOT NULL AND embedding_provider IS NULL;
COMMIT;
