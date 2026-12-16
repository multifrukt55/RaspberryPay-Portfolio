CREATE TABLE public.locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX locations_normalized_name_key
    ON public.locations (lower(btrim(name)));

INSERT INTO public.locations (name)
SELECT min(btrim(location))
FROM public.clients
WHERE location IS NOT NULL AND btrim(location) <> ''
GROUP BY lower(btrim(location));

ALTER TABLE public.client_tags
    ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN color_key TEXT;

WITH ordered AS (
    SELECT id, row_number() OVER (ORDER BY name, id) - 1 AS position
    FROM public.client_tags
)
UPDATE public.client_tags
SET sort_order = ordered.position
FROM ordered
WHERE public.client_tags.id = ordered.id;

-- TEMPORARY DEV/MVP access. Replace after Telegram auth and user isolation.
ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.locations TO anon;
GRANT INSERT ON public.products TO anon;

CREATE POLICY "DEV MVP anon can read locations"
ON public.locations FOR SELECT TO anon USING (true);

CREATE POLICY "DEV MVP anon can create locations"
ON public.locations FOR INSERT TO anon WITH CHECK (true);

CREATE POLICY "DEV MVP anon can create products"
ON public.products FOR INSERT TO anon WITH CHECK (true);
