ALTER TABLE website_sources
  ADD COLUMN IF NOT EXISTS included_paths text[] NOT NULL DEFAULT '{}';
