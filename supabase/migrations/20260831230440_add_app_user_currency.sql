ALTER TABLE public.app_users
  ADD COLUMN currency TEXT NOT NULL DEFAULT 'BYN';

ALTER TABLE public.app_users
  ADD CONSTRAINT app_users_currency_valid
  CHECK (currency IN ('$', 'BYN', 'Р'));

GRANT SELECT (id, currency), UPDATE (currency)
ON TABLE public.app_users
TO authenticated;

CREATE POLICY "Authenticated users can read own currency"
ON public.app_users FOR SELECT TO authenticated
USING (auth_user_id = (SELECT auth.uid()));

CREATE POLICY "Authenticated users can update own currency"
ON public.app_users FOR UPDATE TO authenticated
USING (auth_user_id = (SELECT auth.uid()))
WITH CHECK (auth_user_id = (SELECT auth.uid()));
