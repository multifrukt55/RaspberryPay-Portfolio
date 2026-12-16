-- Stage 3.2BC: atomically assign trusted ownership defaults and replace the
-- temporary DEV/MVP access model with authenticated owner-scoped RLS.

ALTER TABLE public.clients
    ALTER COLUMN owner_id SET DEFAULT public.current_app_user_id();
ALTER TABLE public.operations
    ALTER COLUMN owner_id SET DEFAULT public.current_app_user_id();
ALTER TABLE public.client_tags
    ALTER COLUMN owner_id SET DEFAULT public.current_app_user_id();
ALTER TABLE public.locations
    ALTER COLUMN owner_id SET DEFAULT public.current_app_user_id();
ALTER TABLE public.products
    ALTER COLUMN owner_id SET DEFAULT public.current_app_user_id();

DROP INDEX public.client_tags_normalized_name_key;
CREATE UNIQUE INDEX client_tags_owner_normalized_name_key
    ON public.client_tags (owner_id, (lower(btrim(name))));

DROP INDEX public.locations_normalized_name_key;
CREATE UNIQUE INDEX locations_owner_normalized_name_key
    ON public.locations (owner_id, (lower(btrim(name))));

-- Remove exactly the temporary DEV/MVP policies established by earlier migrations.
DROP POLICY "DEV MVP anon can manage clients" ON public.clients;
DROP POLICY "DEV MVP anon can manage operations" ON public.operations;
DROP POLICY "DEV MVP anon can manage operation items" ON public.operation_items;
DROP POLICY "DEV MVP anon can manage measurements" ON public.measurements;
DROP POLICY "DEV MVP anon can read products" ON public.products;
DROP POLICY "DEV MVP anon can create products" ON public.products;
DROP POLICY "DEV MVP anon can read container types" ON public.container_types;
DROP POLICY "DEV MVP anon can manage client money debts" ON public.client_money_debts;
DROP POLICY "DEV MVP anon can manage client container debts" ON public.client_container_debts;
DROP POLICY "DEV MVP anon can manage client tags" ON public.client_tags;
DROP POLICY "DEV MVP anon can manage client tag links" ON public.client_tag_links;
DROP POLICY "DEV MVP anon can read locations" ON public.locations;
DROP POLICY "DEV MVP anon can create locations" ON public.locations;

-- Replace the compatibility product policy with global-or-owned visibility.
DROP POLICY "Authenticated can read global products" ON public.products;

REVOKE ALL PRIVILEGES ON TABLE
    public.clients,
    public.operations,
    public.operation_items,
    public.measurements,
    public.products,
    public.container_types,
    public.client_money_debts,
    public.client_container_debts,
    public.client_tags,
    public.client_tag_links,
    public.locations,
    public.container_movements
FROM anon;

REVOKE ALL PRIVILEGES ON TABLE
    public.clients,
    public.operations,
    public.operation_items,
    public.measurements,
    public.products,
    public.container_types,
    public.client_money_debts,
    public.client_container_debts,
    public.client_tags,
    public.client_tag_links,
    public.locations,
    public.container_movements
FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.clients,
    public.operations,
    public.operation_items,
    public.measurements,
    public.products,
    public.client_money_debts,
    public.client_container_debts,
    public.client_tags,
    public.locations
TO authenticated;

GRANT SELECT, INSERT, DELETE ON TABLE public.client_tag_links TO authenticated;
GRANT SELECT ON TABLE public.container_types TO authenticated;

REVOKE EXECUTE ON FUNCTION public.current_app_user_id() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.current_app_user_id() FROM anon;
GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated;

CREATE POLICY "Authenticated users can read own clients"
ON public.clients FOR SELECT TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can create own clients"
ON public.clients FOR INSERT TO authenticated
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can update own clients"
ON public.clients FOR UPDATE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()))
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can delete own clients"
ON public.clients FOR DELETE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can read own operations"
ON public.operations FOR SELECT TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can create own operations"
ON public.operations FOR INSERT TO authenticated
WITH CHECK (
    owner_id = (SELECT public.current_app_user_id())
    AND (
        client_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.clients
            WHERE public.clients.id = operations.client_id
              AND public.clients.owner_id = (SELECT public.current_app_user_id())
        )
    )
);

CREATE POLICY "Authenticated users can update own operations"
ON public.operations FOR UPDATE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()))
WITH CHECK (
    owner_id = (SELECT public.current_app_user_id())
    AND (
        client_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.clients
            WHERE public.clients.id = operations.client_id
              AND public.clients.owner_id = (SELECT public.current_app_user_id())
        )
    )
);

CREATE POLICY "Authenticated users can delete own operations"
ON public.operations FOR DELETE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can read own operation items"
ON public.operation_items FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.operations
        WHERE public.operations.id = operation_items.operation_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
);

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
          AND (
              public.products.owner_id IS NULL
              OR public.products.owner_id = (SELECT public.current_app_user_id())
          )
    )
);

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
          AND (
              public.products.owner_id IS NULL
              OR public.products.owner_id = (SELECT public.current_app_user_id())
          )
    )
);

CREATE POLICY "Authenticated users can delete own operation items"
ON public.operation_items FOR DELETE TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.operations
        WHERE public.operations.id = operation_items.operation_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can read own measurements"
ON public.measurements FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.operation_items
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.operation_items.id = measurements.operation_item_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
);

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
            SELECT 1 FROM public.container_types
            WHERE public.container_types.id = measurements.container_type_id
        )
    )
);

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
            SELECT 1 FROM public.container_types
            WHERE public.container_types.id = measurements.container_type_id
        )
    )
);

CREATE POLICY "Authenticated users can delete own measurements"
ON public.measurements FOR DELETE TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.operation_items
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.operation_items.id = measurements.operation_item_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can read allowed products"
ON public.products FOR SELECT TO authenticated
USING (
    owner_id IS NULL
    OR owner_id = (SELECT public.current_app_user_id())
);

CREATE POLICY "Authenticated users can create own products"
ON public.products FOR INSERT TO authenticated
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can update own products"
ON public.products FOR UPDATE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()))
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can delete own products"
ON public.products FOR DELETE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can read own money debts"
ON public.client_money_debts FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_money_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can create own money debts"
ON public.client_money_debts FOR INSERT TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_money_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can update own money debts"
ON public.client_money_debts FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_money_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_money_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can delete own money debts"
ON public.client_money_debts FOR DELETE TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_money_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can read own container debts"
ON public.client_container_debts FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_container_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can create own container debts"
ON public.client_container_debts FOR INSERT TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_container_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
    AND EXISTS (
        SELECT 1 FROM public.container_types
        WHERE public.container_types.id = client_container_debts.container_type_id
    )
);

CREATE POLICY "Authenticated users can update own container debts"
ON public.client_container_debts FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_container_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_container_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
    AND EXISTS (
        SELECT 1 FROM public.container_types
        WHERE public.container_types.id = client_container_debts.container_type_id
    )
);

CREATE POLICY "Authenticated users can delete own container debts"
ON public.client_container_debts FOR DELETE TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_container_debts.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can read own client tags"
ON public.client_tags FOR SELECT TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can create own client tags"
ON public.client_tags FOR INSERT TO authenticated
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can update own client tags"
ON public.client_tags FOR UPDATE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()))
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can delete own client tags"
ON public.client_tags FOR DELETE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can read own client tag links"
ON public.client_tag_links FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_tag_links.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
    AND EXISTS (
        SELECT 1 FROM public.client_tags
        WHERE public.client_tags.id = client_tag_links.tag_id
          AND public.client_tags.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can create own client tag links"
ON public.client_tag_links FOR INSERT TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_tag_links.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
    AND EXISTS (
        SELECT 1 FROM public.client_tags
        WHERE public.client_tags.id = client_tag_links.tag_id
          AND public.client_tags.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can delete own client tag links"
ON public.client_tag_links FOR DELETE TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.clients
        WHERE public.clients.id = client_tag_links.client_id
          AND public.clients.owner_id = (SELECT public.current_app_user_id())
    )
    AND EXISTS (
        SELECT 1 FROM public.client_tags
        WHERE public.client_tags.id = client_tag_links.tag_id
          AND public.client_tags.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can read own locations"
ON public.locations FOR SELECT TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can create own locations"
ON public.locations FOR INSERT TO authenticated
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can update own locations"
ON public.locations FOR UPDATE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()))
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can delete own locations"
ON public.locations FOR DELETE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));
