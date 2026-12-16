-- TEMPORARY DEV/MVP grant for global client tag deletion.
-- Replace with authenticated per-user policies when Telegram auth is added.
GRANT DELETE ON public.client_tags TO anon;
