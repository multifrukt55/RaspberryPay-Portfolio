ALTER TABLE public.app_users
  ADD COLUMN display_name TEXT;

ALTER TABLE public.app_users
  ADD CONSTRAINT app_users_display_name_valid
  CHECK (
    display_name IS NULL
    OR (
      display_name = pg_catalog.btrim(display_name)
      AND pg_catalog.char_length(display_name) BETWEEN 1 AND 100
    )
  );
