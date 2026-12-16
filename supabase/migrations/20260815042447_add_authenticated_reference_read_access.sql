-- Compatibility read access for verified Supabase Auth sessions.
-- Products currently contain only canonical seed rows; both tables are global read-only references.

REVOKE ALL PRIVILEGES ON TABLE public.products FROM authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.container_types FROM authenticated;

GRANT SELECT ON TABLE public.products TO authenticated;
GRANT SELECT ON TABLE public.container_types TO authenticated;

CREATE POLICY "Authenticated can read global products"
ON public.products
FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Authenticated can read container types"
ON public.container_types
FOR SELECT
TO authenticated
USING (true);
