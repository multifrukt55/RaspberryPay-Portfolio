-- TEMPORARY DEV/MVP policies.
-- Replace these permissive anon policies when Telegram auth and per-user data isolation are added.

ALTER TABLE public.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.container_types ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.products, public.container_types TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE
ON public.operations, public.operation_items, public.measurements
TO anon;

CREATE POLICY "DEV MVP anon can read products"
ON public.products
FOR SELECT
TO anon
USING (true);

CREATE POLICY "DEV MVP anon can read container types"
ON public.container_types
FOR SELECT
TO anon
USING (true);

CREATE POLICY "DEV MVP anon can manage operations"
ON public.operations
FOR ALL
TO anon
USING (true)
WITH CHECK (true);

CREATE POLICY "DEV MVP anon can manage operation items"
ON public.operation_items
FOR ALL
TO anon
USING (true)
WITH CHECK (true);

CREATE POLICY "DEV MVP anon can manage measurements"
ON public.measurements
FOR ALL
TO anon
USING (true)
WITH CHECK (true);
