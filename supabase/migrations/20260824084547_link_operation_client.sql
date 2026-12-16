-- Stage 5: link an owned operation to an owned client without rewriting the
-- operation aggregate. RLS remains active because the function is invoker-safe.
CREATE FUNCTION public.link_operation_client(
    p_operation_id UUID,
    p_client_id UUID
)
RETURNS public.operations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_owner_id UUID;
    v_operation public.operations%ROWTYPE;
BEGIN
    v_owner_id := public.current_app_user_id();
    IF v_owner_id IS NULL THEN
        RAISE EXCEPTION 'Authenticated session is not bound to an app user';
    END IF;

    UPDATE public.operations AS operation
    SET client_id = client.id,
        client_name = client.name,
        is_edited = TRUE,
        updated_at = NOW()
    FROM public.clients AS client
    WHERE operation.id = p_operation_id
      AND operation.owner_id = v_owner_id
      AND client.id = p_client_id
      AND client.owner_id = v_owner_id
    RETURNING operation.* INTO v_operation;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Operation or client does not exist or is not owned by the current user';
    END IF;

    RETURN v_operation;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.link_operation_client(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.link_operation_client(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.link_operation_client(UUID, UUID) TO authenticated;
