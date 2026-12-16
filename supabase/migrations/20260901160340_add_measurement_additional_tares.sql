ALTER TABLE public.operation_items
    ADD COLUMN position INTEGER;

WITH ordered AS (
    SELECT id, row_number() OVER (PARTITION BY operation_id ORDER BY id) - 1 AS position
    FROM public.operation_items
)
UPDATE public.operation_items AS item
SET position = ordered.position
FROM ordered
WHERE item.id = ordered.id;

ALTER TABLE public.operation_items
    ALTER COLUMN position SET NOT NULL,
    ALTER COLUMN position SET DEFAULT 0;

CREATE UNIQUE INDEX operation_items_operation_position_idx
    ON public.operation_items (operation_id, position);

ALTER TABLE public.measurements
    ADD COLUMN position INTEGER;

WITH ordered AS (
    SELECT id, row_number() OVER (PARTITION BY operation_item_id ORDER BY id) - 1 AS position
    FROM public.measurements
)
UPDATE public.measurements AS measurement
SET position = ordered.position
FROM ordered
WHERE measurement.id = ordered.id;

ALTER TABLE public.measurements
    ALTER COLUMN position SET NOT NULL,
    ALTER COLUMN position SET DEFAULT 0;

CREATE UNIQUE INDEX measurements_item_position_idx
    ON public.measurements (operation_item_id, position);

CREATE FUNCTION public.assign_operation_child_position()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
    IF TG_TABLE_NAME = 'operation_items' THEN
        SELECT COALESCE(max(item.position) + 1, 0)
        INTO NEW.position
        FROM public.operation_items AS item
        WHERE item.operation_id = NEW.operation_id;
    ELSE
        SELECT COALESCE(max(measurement.position) + 1, 0)
        INTO NEW.position
        FROM public.measurements AS measurement
        WHERE measurement.operation_item_id = NEW.operation_item_id;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.assign_operation_child_position() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.assign_operation_child_position() FROM anon;
REVOKE EXECUTE ON FUNCTION public.assign_operation_child_position() FROM authenticated;

CREATE TRIGGER operation_items_assign_position
BEFORE INSERT ON public.operation_items
FOR EACH ROW EXECUTE FUNCTION public.assign_operation_child_position();

CREATE TRIGGER measurements_assign_position
BEFORE INSERT ON public.measurements
FOR EACH ROW EXECUTE FUNCTION public.assign_operation_child_position();

CREATE TABLE public.measurement_tares (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    measurement_id UUID NOT NULL REFERENCES public.measurements (id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    container_type_id UUID NULL REFERENCES public.container_types (id),
    custom_container_weight NUMERIC(10,3) NULL,
    custom_container_name TEXT NULL,
    container_count INTEGER NOT NULL,
    CONSTRAINT measurement_tares_position_nonnegative CHECK (position >= 0),
    CONSTRAINT measurement_tares_count_positive CHECK (container_count > 0),
    CONSTRAINT measurement_tares_source_valid CHECK (
        (
            container_type_id IS NOT NULL
            AND custom_container_weight IS NULL
            AND custom_container_name IS NULL
        )
        OR (
            container_type_id IS NULL
            AND custom_container_weight > 0
            AND (
                custom_container_name IS NULL
                OR char_length(btrim(custom_container_name)) BETWEEN 1 AND 120
            )
        )
    ),
    CONSTRAINT measurement_tares_measurement_position_key UNIQUE (measurement_id, position)
);

CREATE INDEX measurement_tares_container_type_idx
    ON public.measurement_tares (container_type_id);

ALTER TABLE public.measurement_tares ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.measurement_tares FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE public.measurement_tares FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.measurement_tares FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.measurement_tares TO authenticated;

CREATE POLICY "Authenticated users can read own measurement tares"
ON public.measurement_tares FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.measurements
        JOIN public.operation_items
          ON public.operation_items.id = public.measurements.operation_item_id
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.measurements.id = measurement_tares.measurement_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE POLICY "Authenticated users can create own measurement tares"
ON public.measurement_tares FOR INSERT TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.measurements
        JOIN public.operation_items
          ON public.operation_items.id = public.measurements.operation_item_id
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.measurements.id = measurement_tares.measurement_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
    AND (
        container_type_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.container_types
            WHERE public.container_types.id = measurement_tares.container_type_id
              AND public.container_types.owner_id = (SELECT public.current_app_user_id())
              AND public.container_types.archived = FALSE
        )
    )
);

CREATE POLICY "Authenticated users can update own measurement tares"
ON public.measurement_tares FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.measurements
        JOIN public.operation_items
          ON public.operation_items.id = public.measurements.operation_item_id
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.measurements.id = measurement_tares.measurement_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.measurements
        JOIN public.operation_items
          ON public.operation_items.id = public.measurements.operation_item_id
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.measurements.id = measurement_tares.measurement_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
    AND (
        container_type_id IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.container_types
            WHERE public.container_types.id = measurement_tares.container_type_id
              AND public.container_types.owner_id = (SELECT public.current_app_user_id())
              AND public.container_types.archived = FALSE
        )
    )
);

CREATE POLICY "Authenticated users can delete own measurement tares"
ON public.measurement_tares FOR DELETE TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.measurements
        JOIN public.operation_items
          ON public.operation_items.id = public.measurements.operation_item_id
        JOIN public.operations
          ON public.operations.id = public.operation_items.operation_id
        WHERE public.measurements.id = measurement_tares.measurement_id
          AND public.operations.owner_id = (SELECT public.current_app_user_id())
    )
);

CREATE OR REPLACE FUNCTION public.save_operation(p_payload JSONB, p_outside_shift BOOLEAN)
RETURNS public.operations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_custom_container_names JSONB;
    v_operation public.operations;
    v_is_edit BOOLEAN;
BEGIN
    IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Operation payload must be a JSON object';
    END IF;

    IF p_payload ? 'shift_id' THEN
        RAISE EXCEPTION 'Operation payload contains a forbidden shift field';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(p_payload -> 'items', '[]'::JSONB)) AS item(value)
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(item.value -> 'measurements', '[]'::JSONB)) AS measurement(value)
        WHERE jsonb_typeof(COALESCE(measurement.value -> 'additional_tares', '[]'::JSONB)) IS DISTINCT FROM 'array'
    ) THEN
        RAISE EXCEPTION 'Additional tares must be a JSON array';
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

    PERFORM set_config('raspberrypay.custom_container_names', v_custom_container_names::TEXT, TRUE);
    PERFORM set_config('raspberrypay.custom_container_name_position', '0', TRUE);
    PERFORM set_config(
        'raspberrypay.outside_shift',
        CASE WHEN COALESCE(p_outside_shift, FALSE) THEN 'true' ELSE 'false' END,
        TRUE
    );

    v_is_edit := NULLIF(p_payload ->> 'operation_id', '') IS NOT NULL;
    v_operation := public.save_operation(p_payload);

    WITH desired AS (
        SELECT
            item.ordinality - 1 AS item_position,
            measurement.ordinality - 1 AS measurement_position,
            NULLIF(btrim(measurement.value ->> 'custom_container_name'), '') AS custom_container_name,
            COALESCE(measurement.value -> 'additional_tares', '[]'::JSONB) AS additional_tares
        FROM jsonb_array_elements(COALESCE(p_payload -> 'items', '[]'::JSONB))
            WITH ORDINALITY AS item(value, ordinality)
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(item.value -> 'measurements', '[]'::JSONB))
            WITH ORDINALITY AS measurement(value, ordinality)
    ), matched AS (
        SELECT stored_measurement.id AS measurement_id, desired.custom_container_name, desired.additional_tares
        FROM desired
        JOIN public.operation_items AS operation_item
          ON operation_item.operation_id = v_operation.id
         AND operation_item.position = desired.item_position
        JOIN public.measurements AS stored_measurement
          ON stored_measurement.operation_item_id = operation_item.id
         AND stored_measurement.position = desired.measurement_position
    )
    UPDATE public.measurements AS stored_measurement
    SET custom_container_name = matched.custom_container_name
    FROM matched
    WHERE stored_measurement.id = matched.measurement_id
      AND stored_measurement.custom_container_name IS DISTINCT FROM matched.custom_container_name;

    WITH desired AS (
        SELECT
            item.ordinality - 1 AS item_position,
            measurement.ordinality - 1 AS measurement_position
        FROM jsonb_array_elements(COALESCE(p_payload -> 'items', '[]'::JSONB))
            WITH ORDINALITY AS item(value, ordinality)
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(item.value -> 'measurements', '[]'::JSONB))
            WITH ORDINALITY AS measurement(value, ordinality)
    ), matched AS (
        SELECT stored_measurement.id AS measurement_id
        FROM desired
        JOIN public.operation_items AS operation_item
          ON operation_item.operation_id = v_operation.id
         AND operation_item.position = desired.item_position
        JOIN public.measurements AS stored_measurement
          ON stored_measurement.operation_item_id = operation_item.id
         AND stored_measurement.position = desired.measurement_position
    )
    DELETE FROM public.measurement_tares AS tare
    USING matched
    WHERE tare.measurement_id = matched.measurement_id;

    WITH desired AS (
        SELECT
            item.ordinality - 1 AS item_position,
            measurement.ordinality - 1 AS measurement_position,
            COALESCE(measurement.value -> 'additional_tares', '[]'::JSONB) AS additional_tares
        FROM jsonb_array_elements(COALESCE(p_payload -> 'items', '[]'::JSONB))
            WITH ORDINALITY AS item(value, ordinality)
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(item.value -> 'measurements', '[]'::JSONB))
            WITH ORDINALITY AS measurement(value, ordinality)
    ), matched AS (
        SELECT stored_measurement.id AS measurement_id, desired.additional_tares
        FROM desired
        JOIN public.operation_items AS operation_item
          ON operation_item.operation_id = v_operation.id
         AND operation_item.position = desired.item_position
        JOIN public.measurements AS stored_measurement
          ON stored_measurement.operation_item_id = operation_item.id
         AND stored_measurement.position = desired.measurement_position
    )
    INSERT INTO public.measurement_tares (
        measurement_id,
        position,
        container_type_id,
        custom_container_weight,
        custom_container_name,
        container_count
    )
    SELECT
        matched.measurement_id,
        tare.ordinality - 1,
        NULLIF(tare.value ->> 'container_type_id', '')::UUID,
        NULLIF(tare.value ->> 'custom_container_weight', '')::NUMERIC,
        NULLIF(btrim(tare.value ->> 'custom_container_name'), ''),
        (tare.value ->> 'container_count')::INTEGER
    FROM matched
    CROSS JOIN LATERAL jsonb_array_elements(matched.additional_tares)
        WITH ORDINALITY AS tare(value, ordinality);

    IF EXISTS (
        SELECT 1
        FROM public.operation_items AS item
        JOIN public.measurements AS measurement ON measurement.operation_item_id = item.id
        LEFT JOIN public.container_types AS primary_container ON primary_container.id = measurement.container_type_id
        LEFT JOIN LATERAL (
            SELECT COALESCE(sum(
                COALESCE(extra.custom_container_weight, extra_container.weight, 0) * extra.container_count
            ), 0) AS weight
            FROM public.measurement_tares AS extra
            LEFT JOIN public.container_types AS extra_container ON extra_container.id = extra.container_type_id
            WHERE extra.measurement_id = measurement.id
        ) AS additional ON TRUE
        WHERE item.operation_id = v_operation.id
          AND round(
              measurement.gross_weight
              - COALESCE(measurement.custom_container_weight, primary_container.weight, 0) * measurement.container_count
              - additional.weight,
              3
          ) <= 0
    ) THEN
        RAISE EXCEPTION 'Measurement net weight must be positive';
    END IF;

    WITH measurement_totals AS (
        SELECT
            item.id AS operation_item_id,
            item.price,
            round(
                measurement.gross_weight
                - COALESCE(measurement.custom_container_weight, primary_container.weight, 0) * measurement.container_count
                - additional.weight,
                3
            ) AS net_weight
        FROM public.operation_items AS item
        JOIN public.measurements AS measurement ON measurement.operation_item_id = item.id
        LEFT JOIN public.container_types AS primary_container ON primary_container.id = measurement.container_type_id
        LEFT JOIN LATERAL (
            SELECT COALESCE(sum(
                COALESCE(extra.custom_container_weight, extra_container.weight, 0) * extra.container_count
            ), 0) AS weight
            FROM public.measurement_tares AS extra
            LEFT JOIN public.container_types AS extra_container ON extra_container.id = extra.container_type_id
            WHERE extra.measurement_id = measurement.id
        ) AS additional ON TRUE
        WHERE item.operation_id = v_operation.id
    ), item_totals AS (
        SELECT
            operation_item_id,
            price,
            round(sum(net_weight), 3) AS net_weight
        FROM measurement_totals
        GROUP BY operation_item_id, price
    ), totals AS (
        SELECT
            round(sum(net_weight), 3) AS net_weight,
            round(sum(round(net_weight * price, 2)), 2) AS amount
        FROM item_totals
    )
    UPDATE public.operations AS operation
    SET total_net_weight = totals.net_weight,
        total_amount = totals.amount,
        is_edited = CASE WHEN v_is_edit THEN TRUE ELSE operation.is_edited END,
        updated_at = CASE WHEN v_is_edit THEN now() ELSE operation.updated_at END
    FROM totals
    WHERE operation.id = v_operation.id
    RETURNING operation.* INTO v_operation;

    RETURN v_operation;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_operation(JSONB, BOOLEAN) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.save_operation(JSONB, BOOLEAN) FROM anon;
GRANT EXECUTE ON FUNCTION public.save_operation(JSONB, BOOLEAN) TO authenticated;
