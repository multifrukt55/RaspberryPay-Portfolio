-- Shifts Stage 1: owner-scoped shift lifecycle and atomic operation assignment.

CREATE TABLE public.shifts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL DEFAULT public.current_app_user_id(),
    opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at TIMESTAMPTZ NULL,
    closing_note TEXT NULL,
    is_edited BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT shifts_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.app_users (id)
        ON UPDATE NO ACTION ON DELETE NO ACTION,
    CONSTRAINT shifts_closed_after_opened_check
        CHECK (closed_at IS NULL OR closed_at >= opened_at)
);

CREATE UNIQUE INDEX shifts_one_active_per_owner_idx
    ON public.shifts (owner_id)
    WHERE closed_at IS NULL;

CREATE INDEX shifts_owner_opened_at_idx
    ON public.shifts (owner_id, opened_at DESC);

ALTER TABLE public.operations
    ADD COLUMN shift_id UUID NULL,
    ADD CONSTRAINT operations_shift_id_fkey
        FOREIGN KEY (shift_id) REFERENCES public.shifts (id)
        ON UPDATE NO ACTION ON DELETE NO ACTION;

CREATE INDEX idx_operations_shift_id ON public.operations (shift_id);

ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.shifts FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE public.shifts FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.shifts FROM authenticated;
GRANT SELECT ON TABLE public.shifts TO authenticated;

CREATE POLICY "Authenticated users can read own shifts"
ON public.shifts FOR SELECT TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()));

CREATE FUNCTION public.open_shift()
RETURNS public.shifts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner_id UUID;
    v_shift public.shifts%ROWTYPE;
BEGIN
    v_owner_id := public.current_app_user_id();
    IF v_owner_id IS NULL THEN
        RAISE EXCEPTION 'Authenticated session is not bound to an app user';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(v_owner_id::TEXT, 0));

    SELECT shift.*
    INTO v_shift
    FROM public.shifts AS shift
    WHERE shift.owner_id = v_owner_id
      AND shift.closed_at IS NULL;

    IF FOUND THEN
        RETURN v_shift;
    END IF;

    INSERT INTO public.shifts (owner_id, opened_at, updated_at)
    VALUES (v_owner_id, now(), now())
    RETURNING * INTO v_shift;

    RETURN v_shift;
END;
$$;

CREATE FUNCTION public.close_shift()
RETURNS public.shifts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner_id UUID;
    v_shift public.shifts%ROWTYPE;
BEGIN
    v_owner_id := public.current_app_user_id();
    IF v_owner_id IS NULL THEN
        RAISE EXCEPTION 'Authenticated session is not bound to an app user';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(v_owner_id::TEXT, 0));

    UPDATE public.shifts AS shift
    SET closed_at = now(),
        updated_at = now()
    WHERE shift.owner_id = v_owner_id
      AND shift.closed_at IS NULL
    RETURNING shift.* INTO v_shift;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No active shift exists for the current user';
    END IF;

    RETURN v_shift;
END;
$$;

REVOKE ALL ON FUNCTION public.open_shift() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.open_shift() FROM anon;
REVOKE ALL ON FUNCTION public.close_shift() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_shift() FROM anon;
GRANT EXECUTE ON FUNCTION public.open_shift() TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_shift() TO authenticated;

CREATE FUNCTION public.assign_operation_shift()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_owner_id UUID;
    v_outside_shift BOOLEAN;
BEGIN
    v_owner_id := public.current_app_user_id();
    IF v_owner_id IS NULL OR NEW.owner_id IS DISTINCT FROM v_owner_id THEN
        RAISE EXCEPTION 'Operation owner does not match the current app user';
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.shift_id IS DISTINCT FROM OLD.shift_id THEN
            RAISE EXCEPTION 'An existing operation cannot be moved between shifts';
        END IF;
        RETURN NEW;
    END IF;

    v_outside_shift := COALESCE(
        NULLIF(current_setting('raspberrypay.outside_shift', TRUE), '')::BOOLEAN,
        FALSE
    );

    NEW.shift_id := NULL;
    IF NOT v_outside_shift THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(v_owner_id::TEXT, 0));

        SELECT shift.id
        INTO NEW.shift_id
        FROM public.shifts AS shift
        WHERE shift.owner_id = v_owner_id
          AND shift.closed_at IS NULL;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_operation_shift() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assign_operation_shift() FROM anon;
REVOKE ALL ON FUNCTION public.assign_operation_shift() FROM authenticated;

CREATE TRIGGER assign_operation_shift_before_write
BEFORE INSERT OR UPDATE OF shift_id ON public.operations
FOR EACH ROW
EXECUTE FUNCTION public.assign_operation_shift();

DROP POLICY "Authenticated users can create own operations" ON public.operations;
CREATE POLICY "Authenticated users can create own operations"
ON public.operations FOR INSERT TO authenticated
WITH CHECK (
    owner_id = (SELECT public.current_app_user_id())
    AND (
        client_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.clients
            WHERE public.clients.id = operations.client_id
              AND public.clients.owner_id = (SELECT public.current_app_user_id())
        )
    )
    AND (
        shift_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.shifts
            WHERE public.shifts.id = operations.shift_id
              AND public.shifts.owner_id = (SELECT public.current_app_user_id())
        )
    )
);

DROP POLICY "Authenticated users can update own operations" ON public.operations;
CREATE POLICY "Authenticated users can update own operations"
ON public.operations FOR UPDATE TO authenticated
USING (owner_id = (SELECT public.current_app_user_id()))
WITH CHECK (
    owner_id = (SELECT public.current_app_user_id())
    AND (
        client_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.clients
            WHERE public.clients.id = operations.client_id
              AND public.clients.owner_id = (SELECT public.current_app_user_id())
        )
    )
    AND (
        shift_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.shifts
            WHERE public.shifts.id = operations.shift_id
              AND public.shifts.owner_id = (SELECT public.current_app_user_id())
        )
    )
);

CREATE FUNCTION public.save_operation(p_payload JSONB, p_outside_shift BOOLEAN)
RETURNS public.operations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
    IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Operation payload must be a JSON object';
    END IF;

    IF p_payload ? 'shift_id' THEN
        RAISE EXCEPTION 'Operation payload contains a forbidden shift field';
    END IF;

    PERFORM set_config(
        'raspberrypay.outside_shift',
        CASE WHEN COALESCE(p_outside_shift, FALSE) THEN 'true' ELSE 'false' END,
        TRUE
    );

    RETURN public.save_operation(p_payload);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_operation(JSONB, BOOLEAN) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.save_operation(JSONB, BOOLEAN) FROM anon;
GRANT EXECUTE ON FUNCTION public.save_operation(JSONB, BOOLEAN) TO authenticated;
