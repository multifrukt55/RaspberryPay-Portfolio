-- A fresh installation has no legacy records to remove.
-- Require ownership for all existing and future business rows.
BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.clients WHERE owner_id IS NULL)
        OR EXISTS (SELECT 1 FROM public.operations WHERE owner_id IS NULL)
        OR EXISTS (SELECT 1 FROM public.client_tags WHERE owner_id IS NULL)
        OR EXISTS (SELECT 1 FROM public.locations WHERE owner_id IS NULL)
    THEN
        RAISE EXCEPTION 'Cannot require ownership while unowned rows remain';
    END IF;
END
$$;

ALTER TABLE public.clients ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.operations ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.client_tags ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.locations ALTER COLUMN owner_id SET NOT NULL;

COMMIT;
