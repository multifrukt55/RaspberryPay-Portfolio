-- Usage Analytics v0.1: minimal first-party activity without business payloads.

ALTER TABLE public.app_users
    ADD COLUMN last_seen_at TIMESTAMPTZ NULL;

CREATE TABLE public.user_activity_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    app_user_id UUID NOT NULL,
    event_type TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT user_activity_events_app_user_id_fkey
        FOREIGN KEY (app_user_id) REFERENCES public.app_users (id)
        ON UPDATE NO ACTION ON DELETE NO ACTION,
    CONSTRAINT user_activity_events_type_valid CHECK (
        event_type IN (
            'app_open',
            'shift_open',
            'shift_close',
            'purchase_saved',
            'sale_saved',
            'client_created'
        )
    )
);

CREATE INDEX user_activity_events_user_created_at_idx
    ON public.user_activity_events (app_user_id, created_at DESC);

ALTER TABLE public.user_activity_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.user_activity_events FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE public.user_activity_events FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.user_activity_events FROM authenticated;
GRANT SELECT ON TABLE public.user_activity_events TO service_role;

CREATE POLICY "Authenticated users can create own activity events"
ON public.user_activity_events FOR INSERT TO authenticated
WITH CHECK (app_user_id = (SELECT public.current_app_user_id()));

CREATE FUNCTION public.track_user_activity(p_event_type TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_app_user_id UUID;
BEGIN
    IF (SELECT auth.uid()) IS NULL THEN
        RAISE EXCEPTION 'Authenticated session is required';
    END IF;

    IF p_event_type IS NULL OR p_event_type NOT IN (
        'app_open',
        'shift_open',
        'shift_close',
        'purchase_saved',
        'sale_saved',
        'client_created'
    ) THEN
        RAISE EXCEPTION 'Unsupported activity event type';
    END IF;

    v_app_user_id := public.current_app_user_id();
    IF v_app_user_id IS NULL THEN
        RAISE EXCEPTION 'Authenticated session is not bound to an app user';
    END IF;

    INSERT INTO public.user_activity_events (app_user_id, event_type)
    VALUES (v_app_user_id, p_event_type);

    IF p_event_type = 'app_open' THEN
        UPDATE public.app_users
        SET last_seen_at = now()
        WHERE id = v_app_user_id;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.track_user_activity(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.track_user_activity(TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.track_user_activity(TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.track_user_activity(TEXT) TO authenticated;

COMMENT ON TABLE public.user_activity_events IS
    'Usage Analytics v0.1: internal app user, whitelisted event type, and timestamp only.';

-- Read-only owner queries (run from the Supabase SQL editor):
--
-- Last activity:
-- SELECT id, display_name, last_seen_at
-- FROM public.app_users
-- ORDER BY last_seen_at DESC NULLS LAST;
--
-- Daily activity:
-- SELECT created_at::date AS date,
--        count(DISTINCT app_user_id) AS unique_active_users,
--        count(*) FILTER (WHERE event_type = 'app_open') AS app_open_count
-- FROM public.user_activity_events
-- GROUP BY created_at::date
-- ORDER BY date DESC;
--
-- Feature usage for the last 7 and 30 days:
-- SELECT event_type,
--        count(*) FILTER (WHERE created_at >= now() - interval '7 days') AS last_7_days,
--        count(*) FILTER (WHERE created_at >= now() - interval '30 days') AS last_30_days
-- FROM public.user_activity_events
-- WHERE created_at >= now() - interval '30 days'
-- GROUP BY event_type
-- ORDER BY event_type;
--
-- Per user:
-- SELECT user_row.id,
--        user_row.display_name,
--        count(event.id) FILTER (WHERE event.event_type = 'app_open') AS app_opens,
--        count(event.id) FILTER (WHERE event.event_type = 'purchase_saved') AS purchases,
--        count(event.id) FILTER (WHERE event.event_type = 'sale_saved') AS sales,
--        count(event.id) FILTER (WHERE event.event_type = 'client_created') AS clients_created,
--        count(event.id) FILTER (WHERE event.event_type = 'shift_open') AS shifts_opened,
--        max(event.created_at) AS last_activity
-- FROM public.app_users AS user_row
-- LEFT JOIN public.user_activity_events AS event ON event.app_user_id = user_row.id
-- GROUP BY user_row.id, user_row.display_name
-- ORDER BY last_activity DESC NULLS LAST;
