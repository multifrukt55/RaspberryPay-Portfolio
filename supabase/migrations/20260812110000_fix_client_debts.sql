CREATE TABLE public.client_money_debts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
    side TEXT NOT NULL CHECK (side IN ('me', 'client')),
    amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_client_money_debts_client_id
    ON public.client_money_debts (client_id);

INSERT INTO public.client_money_debts (client_id, side, amount, comment)
SELECT id, money_debt_side, money_debt_amount, money_debt_comment
FROM public.clients
WHERE money_debt_amount > 0
  AND money_debt_side IN ('me', 'client');

ALTER TABLE public.client_container_debts
    DROP CONSTRAINT client_container_debts_client_id_container_type_id_key,
    ADD CONSTRAINT client_container_debts_client_container_side_key
        UNIQUE (client_id, container_type_id, side);

-- TEMPORARY DEV/MVP policy.
-- Replace this permissive anon policy when Telegram auth and per-user data isolation are added.
ALTER TABLE public.client_money_debts ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_money_debts TO anon;

CREATE POLICY "DEV MVP anon can manage client money debts"
ON public.client_money_debts
FOR ALL
TO anon
USING (true)
WITH CHECK (true);
