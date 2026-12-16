-- Shifts Stage 2: closing reminder lifecycle without changing shift ownership.

ALTER TABLE public.shifts
    ADD COLUMN closing_note_seen_at TIMESTAMPTZ NULL;

CREATE FUNCTION public.close_shift(p_closing_note TEXT)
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
        closing_note = NULLIF(btrim(p_closing_note), ''),
        closing_note_seen_at = NULL,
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

REVOKE ALL ON FUNCTION public.close_shift(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_shift(TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.close_shift(TEXT) TO authenticated;

CREATE FUNCTION public.acknowledge_shift_reminder(p_shift_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner_id UUID;
BEGIN
    v_owner_id := public.current_app_user_id();
    IF v_owner_id IS NULL THEN
        RAISE EXCEPTION 'Authenticated session is not bound to an app user';
    END IF;

    UPDATE public.shifts AS shift
    SET closing_note_seen_at = now(),
        updated_at = now()
    WHERE shift.id = p_shift_id
      AND shift.owner_id = v_owner_id
      AND shift.closed_at IS NOT NULL
      AND shift.closing_note IS NOT NULL
      AND shift.closing_note_seen_at IS NULL;

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.acknowledge_shift_reminder(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.acknowledge_shift_reminder(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.acknowledge_shift_reminder(UUID) TO authenticated;
