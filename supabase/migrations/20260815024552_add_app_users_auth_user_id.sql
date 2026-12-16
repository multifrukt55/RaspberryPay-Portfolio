ALTER TABLE public.app_users
  ADD COLUMN auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.app_users
  ADD CONSTRAINT app_users_auth_user_id_key UNIQUE (auth_user_id);
