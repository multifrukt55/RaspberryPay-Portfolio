ALTER TABLE public.clients
    ADD COLUMN money_debt_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
    ADD COLUMN money_debt_side TEXT,
    ADD COLUMN money_debt_comment TEXT,
    ADD CONSTRAINT clients_money_debt_side_check
        CHECK (money_debt_side IS NULL OR money_debt_side IN ('me', 'client'));

CREATE TABLE public.client_container_debts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
    container_type_id UUID NOT NULL REFERENCES public.container_types (id),
    side TEXT NOT NULL CHECK (side IN ('return', 'receive')),
    quantity INTEGER NOT NULL CHECK (quantity >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (client_id, container_type_id)
);

CREATE INDEX idx_client_container_debts_client_id
    ON public.client_container_debts (client_id);

-- TEMPORARY DEV/MVP policies.
-- Replace these permissive anon policies when Telegram auth and per-user data isolation are added.
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_container_debts ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.clients TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_container_debts TO anon;

CREATE POLICY "DEV MVP anon can manage clients"
ON public.clients
FOR ALL
TO anon
USING (true)
WITH CHECK (true);

CREATE POLICY "DEV MVP anon can manage client container debts"
ON public.client_container_debts
FOR ALL
TO anon
USING (true)
WITH CHECK (true);
