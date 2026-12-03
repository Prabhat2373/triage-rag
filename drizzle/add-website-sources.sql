CREATE TABLE IF NOT EXISTS website_sources (
    id serial PRIMARY KEY,
    org_id integer NOT NULL REFERENCES organizations(id),
    name text NOT NULL,
    url text NOT NULL,
    status text NOT NULL DEFAULT 'queued',
    pages integer NOT NULL DEFAULT 0,
    sections integer NOT NULL DEFAULT 0,
    error text,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS website_sources_org_idx ON website_sources (org_id);

CREATE TABLE IF NOT EXISTS website_sections (
    id serial PRIMARY KEY,
    source_id integer NOT NULL REFERENCES website_sources(id) ON DELETE CASCADE,
    url text NOT NULL,
    title text NOT NULL,
    heading text NOT NULL,
    body text NOT NULL
);
CREATE INDEX IF NOT EXISTS website_sections_source_idx ON website_sections (source_id);
CREATE INDEX IF NOT EXISTS website_sections_search_idx ON website_sections USING gin (
    (setweight(to_tsvector('english', title), 'A') ||
     setweight(to_tsvector('english', heading), 'B') ||
     setweight(to_tsvector('english', body), 'C'))
);
