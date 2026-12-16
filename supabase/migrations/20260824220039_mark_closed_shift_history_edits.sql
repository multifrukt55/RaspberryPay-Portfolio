-- Keep the existing shift marker in sync with post-close operation changes.

CREATE FUNCTION public.mark_closed_shift_edited()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_owner_id UUID;
    v_shift_id UUID;
BEGIN
    v_owner_id := public.current_app_user_id();
    v_shift_id := OLD.shift_id;

    IF v_owner_id IS NOT NULL AND OLD.owner_id IS DISTINCT FROM v_owner_id THEN
        RAISE EXCEPTION 'Operation owner does not match the current app user';
    END IF;

    IF v_shift_id IS NOT NULL THEN
        UPDATE public.shifts AS shift
        SET is_edited = TRUE,
            updated_at = now()
        WHERE shift.id = v_shift_id
          AND shift.owner_id = OLD.owner_id
          AND shift.closed_at IS NOT NULL;
    END IF;

    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_closed_shift_edited() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_closed_shift_edited() FROM anon;
REVOKE ALL ON FUNCTION public.mark_closed_shift_edited() FROM authenticated;

CREATE TRIGGER mark_closed_shift_edited_after_operation_change
AFTER UPDATE OR DELETE ON public.operations
FOR EACH ROW
EXECUTE FUNCTION public.mark_closed_shift_edited();
