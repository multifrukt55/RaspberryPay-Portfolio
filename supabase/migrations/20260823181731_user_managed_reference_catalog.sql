-- Stage 4.2.1: each app user receives an editable starter catalog. Legacy
-- ownerless rows stay intact so historical operation references remain valid.

CREATE FUNCTION public.bootstrap_reference_catalog_for_app_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.products (owner_id, name, archived)
    SELECT NEW.id, seed.name, FALSE
    FROM (
        VALUES
            ('Малина'),
            ('Клубника'),
            ('Черника'),
            ('Голубика'),
            ('Вишня'),
            ('Черешня'),
            ('Смородина'),
            ('Поречка')
    ) AS seed(name)
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.products AS existing
        WHERE existing.owner_id = NEW.id
          AND lower(btrim(existing.name)) = lower(btrim(seed.name))
    );

    INSERT INTO public.container_types (owner_id, name, weight, archived)
    SELECT NEW.id, seed.name, seed.weight, FALSE
    FROM (
        VALUES
            ('Шпилька', 0.200::numeric),
            ('Чешка', 1.100::numeric),
            ('Литовка', 1.150::numeric),
            ('Евротара', 0.500::numeric)
    ) AS seed(name, weight)
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.container_types AS existing
        WHERE existing.owner_id = NEW.id
          AND lower(btrim(existing.name)) = lower(btrim(seed.name))
    );

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_reference_catalog_for_app_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bootstrap_reference_catalog_for_app_user() FROM anon;
REVOKE ALL ON FUNCTION public.bootstrap_reference_catalog_for_app_user() FROM authenticated;

CREATE TRIGGER bootstrap_reference_catalog_after_app_user_insert
AFTER INSERT ON public.app_users
FOR EACH ROW
EXECUTE FUNCTION public.bootstrap_reference_catalog_for_app_user();

-- Idempotent backfill for every existing app user. Archived matching rows count
-- as existing so a deliberately removed starter is never recreated.
INSERT INTO public.products (owner_id, name, archived)
SELECT app_user.id, seed.name, FALSE
FROM public.app_users AS app_user
CROSS JOIN (
    VALUES
        ('Малина'),
        ('Клубника'),
        ('Черника'),
        ('Голубика'),
        ('Вишня'),
        ('Черешня'),
        ('Смородина'),
        ('Поречка')
) AS seed(name)
WHERE NOT EXISTS (
    SELECT 1
    FROM public.products AS existing
    WHERE existing.owner_id = app_user.id
      AND lower(btrim(existing.name)) = lower(btrim(seed.name))
);

INSERT INTO public.container_types (owner_id, name, weight, archived)
SELECT app_user.id, seed.name, seed.weight, FALSE
FROM public.app_users AS app_user
CROSS JOIN (
    VALUES
        ('Шпилька', 0.200::numeric),
        ('Чешка', 1.100::numeric),
        ('Литовка', 1.150::numeric),
        ('Евротара', 0.500::numeric)
) AS seed(name, weight)
WHERE NOT EXISTS (
    SELECT 1
    FROM public.container_types AS existing
    WHERE existing.owner_id = app_user.id
      AND lower(btrim(existing.name)) = lower(btrim(seed.name))
);

-- New operation rows may reference only active catalog entries owned by the
-- current app user. Historical rows keep their existing legacy references.
DROP POLICY "Authenticated users can create own operation items"
    ON public.operation_items;
CREATE POLICY "Authenticated users can create own operation items"
ON public.operation_items FOR INSERT TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.operations
        WHERE public.operations.id = operation_items.operation_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
    AND EXISTS (
        SELECT 1
        FROM public.products
        WHERE public.products.id = operation_items.product_id
          AND public.products.owner_id = (SELECT public.current_app_user_id())
          AND public.products.archived = FALSE
    )
);

DROP POLICY "Authenticated users can update own operation items"
    ON public.operation_items;
CREATE POLICY "Authenticated users can update own operation items"
ON public.operation_items FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.operations
        WHERE public.operations.id = operation_items.operation_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.operations
        WHERE public.operations.id = operation_items.operation_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
    AND EXISTS (
        SELECT 1
        FROM public.products
        WHERE public.products.id = operation_items.product_id
          AND public.products.owner_id = (SELECT public.current_app_user_id())
          AND public.products.archived = FALSE
    )
);

DROP POLICY "Authenticated users can create own measurements"
    ON public.measurements;
CREATE POLICY "Authenticated users can create own measurements"
ON public.measurements FOR INSERT TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.operation_items
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.operation_items.id = measurements.operation_item_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
    AND (
        container_type_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.container_types
            WHERE public.container_types.id = measurements.container_type_id
              AND public.container_types.owner_id = (SELECT public.current_app_user_id())
              AND public.container_types.archived = FALSE
        )
    )
);

DROP POLICY "Authenticated users can update own measurements"
    ON public.measurements;
CREATE POLICY "Authenticated users can update own measurements"
ON public.measurements FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.operation_items
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.operation_items.id = measurements.operation_item_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.operation_items
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.operation_items.id = measurements.operation_item_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
    AND (
        container_type_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.container_types
            WHERE public.container_types.id = measurements.container_type_id
              AND public.container_types.owner_id = (SELECT public.current_app_user_id())
              AND public.container_types.archived = FALSE
        )
    )
);
