-- Stage 4.2: canonical container types remain global/read-only while users can
-- manage their own custom container types under the existing trusted identity.

ALTER TABLE public.container_types
    ADD COLUMN owner_id UUID NULL DEFAULT public.current_app_user_id(),
    ADD CONSTRAINT container_types_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.app_users (id)
        ON UPDATE NO ACTION ON DELETE NO ACTION;

CREATE INDEX idx_container_types_owner_id
    ON public.container_types (owner_id);

DROP POLICY IF EXISTS "Authenticated can read container types"
    ON public.container_types;

GRANT SELECT, INSERT, UPDATE, DELETE
    ON TABLE public.container_types
    TO authenticated;

CREATE POLICY "Authenticated users can read allowed container types"
ON public.container_types
FOR SELECT
TO authenticated
USING (
    owner_id IS NULL
    OR owner_id = (SELECT public.current_app_user_id())
);

CREATE POLICY "Authenticated users can create own container types"
ON public.container_types
FOR INSERT
TO authenticated
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can update own container types"
ON public.container_types
FOR UPDATE
TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()))
WITH CHECK (owner_id = (SELECT public.current_app_user_id()));

CREATE POLICY "Authenticated users can delete own container types"
ON public.container_types
FOR DELETE
TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));
