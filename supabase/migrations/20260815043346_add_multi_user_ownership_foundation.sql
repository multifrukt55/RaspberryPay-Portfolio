-- Stage 3.2A: nullable ownership foundation for multi-user production.
-- Existing rows intentionally remain unowned until explicit manual mapping.

CREATE FUNCTION public.current_app_user_id()
RETURNS UUID
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT public.app_users.id
    FROM public.app_users
    WHERE public.app_users.auth_user_id = (SELECT auth.uid())
$$;

REVOKE EXECUTE ON FUNCTION public.current_app_user_id() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.current_app_user_id() FROM anon;
GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated;

ALTER TABLE public.clients
    ADD COLUMN owner_id UUID NULL,
    ADD CONSTRAINT clients_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.app_users (id)
        ON UPDATE NO ACTION ON DELETE NO ACTION;

ALTER TABLE public.operations
    ADD COLUMN owner_id UUID NULL,
    ADD CONSTRAINT operations_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.app_users (id)
        ON UPDATE NO ACTION ON DELETE NO ACTION;

ALTER TABLE public.client_tags
    ADD COLUMN owner_id UUID NULL,
    ADD CONSTRAINT client_tags_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.app_users (id)
        ON UPDATE NO ACTION ON DELETE NO ACTION;

ALTER TABLE public.locations
    ADD COLUMN owner_id UUID NULL,
    ADD CONSTRAINT locations_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.app_users (id)
        ON UPDATE NO ACTION ON DELETE NO ACTION;

ALTER TABLE public.products
    ADD COLUMN owner_id UUID NULL,
    ADD CONSTRAINT products_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.app_users (id)
        ON UPDATE NO ACTION ON DELETE NO ACTION;

CREATE INDEX idx_clients_owner_id ON public.clients (owner_id);
CREATE INDEX idx_operations_owner_id ON public.operations (owner_id);
CREATE INDEX idx_client_tags_owner_id ON public.client_tags (owner_id);
CREATE INDEX idx_locations_owner_id ON public.locations (owner_id);
CREATE INDEX idx_products_owner_id ON public.products (owner_id);
