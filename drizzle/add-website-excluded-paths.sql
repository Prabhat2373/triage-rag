ALTER TABLE website_sources
  ADD COLUMN IF NOT EXISTS excluded_paths text[] NOT NULL DEFAULT '{}';
