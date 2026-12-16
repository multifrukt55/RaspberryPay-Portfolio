-- Stage 4.2.1 hotfix: existing active duplicates are intentionally preserved.
-- Serialize writes by owner/name and reject only new active duplicates.

CREATE FUNCTION public.reject_active_reference_duplicate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    normalized_name text := pg_catalog.lower(pg_catalog.btrim(NEW.name));
BEGIN
    IF NEW.owner_id IS NULL OR NEW.archived THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.owner_id IS NOT DISTINCT FROM OLD.owner_id
       AND NEW.archived IS NOT DISTINCT FROM OLD.archived
       AND normalized_name = pg_catalog.lower(pg_catalog.btrim(OLD.name)) THEN
        RETURN NEW;
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME || ':' || NEW.owner_id::text || ':' || normalized_name,
            0
        )
    );

    IF TG_TABLE_NAME = 'products' THEN
        IF EXISTS (
            SELECT 1
            FROM public.products AS existing
            WHERE existing.owner_id = NEW.owner_id
              AND existing.archived = FALSE
              AND pg_catalog.lower(pg_catalog.btrim(existing.name)) = normalized_name
              AND existing.id IS DISTINCT FROM NEW.id
        ) THEN
            RAISE EXCEPTION USING
                ERRCODE = '23505',
                MESSAGE = 'Такой товар уже есть',
                CONSTRAINT = 'products_owner_active_normalized_name_key';
        END IF;
    ELSIF TG_TABLE_NAME = 'container_types' THEN
        IF EXISTS (
            SELECT 1
            FROM public.container_types AS existing
            WHERE existing.owner_id = NEW.owner_id
              AND existing.archived = FALSE
              AND pg_catalog.lower(pg_catalog.btrim(existing.name)) = normalized_name
              AND existing.id IS DISTINCT FROM NEW.id
        ) THEN
            RAISE EXCEPTION USING
                ERRCODE = '23505',
                MESSAGE = 'Такая тара уже есть',
                CONSTRAINT = 'container_types_owner_active_normalized_name_key';
        END IF;
    ELSE
        RAISE EXCEPTION 'Unsupported reference table: %.%', TG_TABLE_SCHEMA, TG_TABLE_NAME;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.reject_active_reference_duplicate() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_active_reference_duplicate() FROM anon;
REVOKE ALL ON FUNCTION public.reject_active_reference_duplicate() FROM authenticated;

CREATE TRIGGER reject_active_product_duplicate
BEFORE INSERT OR UPDATE OF owner_id, name, archived ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.reject_active_reference_duplicate();

CREATE TRIGGER reject_active_container_type_duplicate
BEFORE INSERT OR UPDATE OF owner_id, name, archived ON public.container_types
FOR EACH ROW
EXECUTE FUNCTION public.reject_active_reference_duplicate();
