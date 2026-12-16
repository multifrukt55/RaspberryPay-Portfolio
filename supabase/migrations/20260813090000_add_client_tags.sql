CREATE TABLE public.client_tags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    archived BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE UNIQUE INDEX client_tags_normalized_name_key
    ON public.client_tags (lower(btrim(name)));

CREATE TABLE public.client_tag_links (
    client_id UUID NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES public.client_tags (id) ON DELETE CASCADE,
    PRIMARY KEY (client_id, tag_id)
);

CREATE INDEX idx_client_tag_links_tag_id ON public.client_tag_links (tag_id);

-- TEMPORARY DEV/MVP policies.
-- Replace these permissive anon policies when Telegram auth and per-user isolation are added.
ALTER TABLE public.client_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_tag_links ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.client_tags TO anon;
GRANT SELECT, INSERT, DELETE ON public.client_tag_links TO anon;

CREATE POLICY "DEV MVP anon can manage client tags"
ON public.client_tags
FOR ALL
TO anon
USING (true)
WITH CHECK (true);

CREATE POLICY "DEV MVP anon can manage client tag links"
ON public.client_tag_links
FOR ALL
TO anon
USING (true)
WITH CHECK (true);
