ALTER TABLE public.measurements
    ADD COLUMN custom_container_name TEXT;

ALTER TABLE public.measurements
    ADD CONSTRAINT measurements_custom_container_name_check
    CHECK (
        custom_container_name IS NULL
        OR (
            container_type_id IS NULL
            AND custom_container_weight IS NOT NULL
            AND char_length(btrim(custom_container_name)) BETWEEN 1 AND 120
        )
    );

CREATE FUNCTION public.apply_operation_custom_container_name()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_names JSONB;
    v_position INTEGER;
BEGIN
    v_names := NULLIF(
        current_setting('raspberrypay.custom_container_names', TRUE),
        ''
    )::JSONB;

    IF v_names IS NULL OR jsonb_typeof(v_names) IS DISTINCT FROM 'array' THEN
        RETURN NEW;
    END IF;

    v_position := COALESCE(
        NULLIF(current_setting('raspberrypay.custom_container_name_position', TRUE), '')::INTEGER,
        0
    );

    IF v_position < jsonb_array_length(v_names) THEN
        NEW.custom_container_name := NULLIF(btrim(v_names ->> v_position), '');
    END IF;

    PERFORM set_config(
        'raspberrypay.custom_container_name_position',
        (v_position + 1)::TEXT,
        TRUE
    );

    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.apply_operation_custom_container_name() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.apply_operation_custom_container_name() FROM anon;
REVOKE EXECUTE ON FUNCTION public.apply_operation_custom_container_name() FROM authenticated;

CREATE TRIGGER measurements_apply_operation_custom_container_name
BEFORE INSERT ON public.measurements
FOR EACH ROW
EXECUTE FUNCTION public.apply_operation_custom_container_name();

CREATE OR REPLACE FUNCTION public.save_operation(p_payload JSONB, p_outside_shift BOOLEAN)
RETURNS public.operations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_custom_container_names JSONB;
    v_operation public.operations;
    v_names_updated INTEGER;
BEGIN
    IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Operation payload must be a JSON object';
    END IF;

    IF p_payload ? 'shift_id' THEN
        RAISE EXCEPTION 'Operation payload contains a forbidden shift field';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            COALESCE(
                to_jsonb(NULLIF(btrim(measurement.value ->> 'custom_container_name'), '')),
                'null'::JSONB
            )
            ORDER BY item.ordinality, measurement.ordinality
        ),
        '[]'::JSONB
    )
    INTO v_custom_container_names
    FROM jsonb_array_elements(COALESCE(p_payload -> 'items', '[]'::JSONB))
        WITH ORDINALITY AS item(value, ordinality)
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(item.value -> 'measurements', '[]'::JSONB))
        WITH ORDINALITY AS measurement(value, ordinality);

    PERFORM set_config(
        'raspberrypay.custom_container_names',
        v_custom_container_names::TEXT,
        TRUE
    );
    PERFORM set_config('raspberrypay.custom_container_name_position', '0', TRUE);
    PERFORM set_config(
        'raspberrypay.outside_shift',
        CASE WHEN COALESCE(p_outside_shift, FALSE) THEN 'true' ELSE 'false' END,
        TRUE
    );

    v_operation := public.save_operation(p_payload);

    WITH desired AS (
        SELECT
            (item.value ->> 'product_id')::UUID AS product_id,
            (item.value ->> 'price')::NUMERIC AS price,
            NULLIF(measurement.value ->> 'container_type_id', '')::UUID AS container_type_id,
            NULLIF(measurement.value ->> 'custom_container_weight', '')::NUMERIC AS custom_container_weight,
            (measurement.value ->> 'container_count')::INTEGER AS container_count,
            (measurement.value ->> 'gross_weight')::NUMERIC AS gross_weight,
            NULLIF(btrim(measurement.value ->> 'custom_container_name'), '') AS custom_container_name,
            row_number() OVER (
                PARTITION BY
                    (item.value ->> 'product_id')::UUID,
                    (item.value ->> 'price')::NUMERIC,
                    NULLIF(measurement.value ->> 'container_type_id', '')::UUID,
                    NULLIF(measurement.value ->> 'custom_container_weight', '')::NUMERIC,
                    (measurement.value ->> 'container_count')::INTEGER,
                    (measurement.value ->> 'gross_weight')::NUMERIC
                ORDER BY item.ordinality, measurement.ordinality
            ) AS match_order
        FROM jsonb_array_elements(COALESCE(p_payload -> 'items', '[]'::JSONB))
            WITH ORDINALITY AS item(value, ordinality)
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(item.value -> 'measurements', '[]'::JSONB))
            WITH ORDINALITY AS measurement(value, ordinality)
    ), existing AS (
        SELECT
            stored_measurement.id,
            operation_item.product_id,
            operation_item.price,
            stored_measurement.container_type_id,
            stored_measurement.custom_container_weight,
            stored_measurement.container_count,
            stored_measurement.gross_weight,
            row_number() OVER (
                PARTITION BY
                    operation_item.product_id,
                    operation_item.price,
                    stored_measurement.container_type_id,
                    stored_measurement.custom_container_weight,
                    stored_measurement.container_count,
                    stored_measurement.gross_weight
                ORDER BY stored_measurement.id
            ) AS match_order
        FROM public.operation_items AS operation_item
        JOIN public.measurements AS stored_measurement
          ON stored_measurement.operation_item_id = operation_item.id
        WHERE operation_item.operation_id = v_operation.id
    )
    UPDATE public.measurements AS stored_measurement
    SET custom_container_name = desired.custom_container_name
    FROM desired
    JOIN existing
      ON existing.product_id = desired.product_id
     AND existing.price = desired.price
     AND existing.container_type_id IS NOT DISTINCT FROM desired.container_type_id
     AND existing.custom_container_weight IS NOT DISTINCT FROM desired.custom_container_weight
     AND existing.container_count = desired.container_count
     AND existing.gross_weight = desired.gross_weight
     AND existing.match_order = desired.match_order
    WHERE stored_measurement.id = existing.id
      AND stored_measurement.custom_container_name IS DISTINCT FROM desired.custom_container_name;

    GET DIAGNOSTICS v_names_updated = ROW_COUNT;

    IF v_names_updated > 0 THEN
        UPDATE public.operations
        SET is_edited = TRUE,
            updated_at = now()
        WHERE id = v_operation.id
        RETURNING * INTO v_operation;
    END IF;

    RETURN v_operation;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_operation(JSONB, BOOLEAN) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.save_operation(JSONB, BOOLEAN) FROM anon;
GRANT EXECUTE ON FUNCTION public.save_operation(JSONB, BOOLEAN) TO authenticated;
