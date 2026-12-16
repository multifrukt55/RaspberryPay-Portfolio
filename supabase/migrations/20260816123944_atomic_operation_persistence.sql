-- Stage 3.3B: persist an operation aggregate atomically and make aggregate
-- deletion a single statement through cascading child foreign keys.

ALTER TABLE public.operation_items
    DROP CONSTRAINT operation_items_operation_id_fkey,
    ADD CONSTRAINT operation_items_operation_id_fkey
        FOREIGN KEY (operation_id) REFERENCES public.operations (id)
        ON UPDATE NO ACTION ON DELETE CASCADE;

ALTER TABLE public.measurements
    DROP CONSTRAINT measurements_operation_item_id_fkey,
    ADD CONSTRAINT measurements_operation_item_id_fkey
        FOREIGN KEY (operation_item_id) REFERENCES public.operation_items (id)
        ON UPDATE NO ACTION ON DELETE CASCADE;

CREATE FUNCTION public.save_operation(p_payload JSONB)
RETURNS public.operations
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_owner_id UUID;
    v_operation_id UUID;
    v_type public.operation_type;
    v_client_id UUID;
    v_client_name TEXT;
    v_comment TEXT;
    v_items JSONB;
    v_item JSONB;
    v_measurements JSONB;
    v_measurement JSONB;
    v_product_id UUID;
    v_operation_item_id UUID;
    v_container_type_id UUID;
    v_price NUMERIC;
    v_container_count_numeric NUMERIC;
    v_container_count INTEGER;
    v_gross_weight NUMERIC;
    v_custom_container_weight NUMERIC;
    v_container_weight NUMERIC;
    v_measurement_net NUMERIC;
    v_item_net NUMERIC;
    v_total_net_weight NUMERIC := 0;
    v_total_amount NUMERIC := 0;
    v_incoming_items_snapshot JSONB;
    v_current_items_snapshot JSONB;
    v_incoming_snapshot JSONB;
    v_current_snapshot JSONB;
    v_operation public.operations%ROWTYPE;
BEGIN
    v_owner_id := public.current_app_user_id();
    IF v_owner_id IS NULL THEN
        RAISE EXCEPTION 'Authenticated session is not bound to an app user';
    END IF;

    IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Operation payload must be a JSON object';
    END IF;

    IF p_payload ?| ARRAY['owner_id', 'app_user_id', 'telegram_user_id', 'auth_user_id'] THEN
        RAISE EXCEPTION 'Operation payload contains a forbidden identity field';
    END IF;

    v_operation_id := NULLIF(p_payload ->> 'operation_id', '')::UUID;

    IF NULLIF(p_payload ->> 'type', '') IS NULL THEN
        RAISE EXCEPTION 'Operation type is required';
    END IF;
    v_type := (p_payload ->> 'type')::public.operation_type;

    v_client_id := NULLIF(p_payload ->> 'client_id', '')::UUID;
    v_client_name := NULLIF(btrim(p_payload ->> 'client_name'), '');
    v_comment := NULLIF(btrim(p_payload ->> 'comment'), '');
    v_items := p_payload -> 'items';

    IF jsonb_typeof(v_items) IS DISTINCT FROM 'array' OR jsonb_array_length(v_items) = 0 THEN
        RAISE EXCEPTION 'Operation must contain at least one item';
    END IF;

    IF v_operation_id IS NOT NULL THEN
        SELECT operation.*
        INTO v_operation
        FROM public.operations AS operation
        WHERE operation.id = v_operation_id
          AND operation.owner_id = v_owner_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Operation does not exist or is not owned by the current user';
        END IF;
    END IF;

    IF v_client_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.clients AS client
        WHERE client.id = v_client_id
          AND client.owner_id = v_owner_id
    ) THEN
        RAISE EXCEPTION 'Client does not exist or is not owned by the current user';
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items)
    LOOP
        IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Each operation item must be a JSON object';
        END IF;

        v_product_id := NULLIF(v_item ->> 'product_id', '')::UUID;
        v_price := NULLIF(v_item ->> 'price', '')::NUMERIC;
        v_measurements := v_item -> 'measurements';

        IF v_product_id IS NULL OR NOT EXISTS (
            SELECT 1
            FROM public.products AS product
            WHERE product.id = v_product_id
              AND (product.owner_id IS NULL OR product.owner_id = v_owner_id)
        ) THEN
            RAISE EXCEPTION 'Product does not exist or is not available to the current user';
        END IF;

        IF v_price IS NULL OR v_price <= 0 THEN
            RAISE EXCEPTION 'Item price must be positive';
        END IF;

        IF jsonb_typeof(v_measurements) IS DISTINCT FROM 'array'
            OR jsonb_array_length(v_measurements) = 0
        THEN
            RAISE EXCEPTION 'Each operation item must contain at least one measurement';
        END IF;

        v_item_net := 0;

        FOR v_measurement IN SELECT value FROM jsonb_array_elements(v_measurements)
        LOOP
            IF jsonb_typeof(v_measurement) IS DISTINCT FROM 'object' THEN
                RAISE EXCEPTION 'Each measurement must be a JSON object';
            END IF;

            v_container_type_id := NULLIF(v_measurement ->> 'container_type_id', '')::UUID;
            v_custom_container_weight := NULLIF(
                v_measurement ->> 'custom_container_weight',
                ''
            )::NUMERIC;
            v_container_count_numeric := NULLIF(v_measurement ->> 'container_count', '')::NUMERIC;
            v_gross_weight := NULLIF(v_measurement ->> 'gross_weight', '')::NUMERIC;

            IF v_container_count_numeric IS NULL
                OR v_container_count_numeric <= 0
                OR trunc(v_container_count_numeric) <> v_container_count_numeric
                OR v_container_count_numeric > 2147483647
            THEN
                RAISE EXCEPTION 'Measurement container count must be a positive integer';
            END IF;
            v_container_count := v_container_count_numeric::INTEGER;

            IF v_gross_weight IS NULL OR v_gross_weight <= 0 THEN
                RAISE EXCEPTION 'Measurement gross weight must be positive';
            END IF;

            IF v_custom_container_weight IS NOT NULL AND v_custom_container_weight < 0 THEN
                RAISE EXCEPTION 'Custom container weight cannot be negative';
            END IF;

            v_container_weight := NULL;
            IF v_container_type_id IS NOT NULL THEN
                SELECT container_type.weight
                INTO v_container_weight
                FROM public.container_types AS container_type
                WHERE container_type.id = v_container_type_id;

                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Container type does not exist';
                END IF;
            END IF;

            v_measurement_net := round(
                v_gross_weight
                - COALESCE(v_custom_container_weight, v_container_weight, 0) * v_container_count,
                3
            );

            IF v_measurement_net < 0 THEN
                RAISE EXCEPTION 'Measurement net weight cannot be negative';
            END IF;

            v_item_net := round(v_item_net + v_measurement_net, 3);
        END LOOP;

        v_total_net_weight := round(v_total_net_weight + v_item_net, 3);
        v_total_amount := round(v_total_amount + round(v_item_net * v_price, 2), 2);
    END LOOP;

    WITH normalized_items AS (
        SELECT jsonb_build_object(
            'product_id', (item.value ->> 'product_id')::UUID,
            'price', (item.value ->> 'price')::NUMERIC,
            'measurements', (
                SELECT COALESCE(jsonb_agg(measurement.object ORDER BY measurement.object::TEXT), '[]'::JSONB)
                FROM (
                    SELECT jsonb_build_object(
                        'container_type_id', NULLIF(entry.value ->> 'container_type_id', '')::UUID,
                        'custom_container_weight', NULLIF(
                            entry.value ->> 'custom_container_weight',
                            ''
                        )::NUMERIC,
                        'container_count', (entry.value ->> 'container_count')::INTEGER,
                        'gross_weight', (entry.value ->> 'gross_weight')::NUMERIC
                    ) AS object
                    FROM jsonb_array_elements(item.value -> 'measurements') AS entry
                ) AS measurement
            )
        ) AS object
        FROM jsonb_array_elements(v_items) AS item
    )
    SELECT COALESCE(jsonb_agg(object ORDER BY object::TEXT), '[]'::JSONB)
    INTO v_incoming_items_snapshot
    FROM normalized_items;

    v_incoming_snapshot := jsonb_build_object(
        'type', v_type::TEXT,
        'client_id', v_client_id,
        'client_name', v_client_name,
        'comment', v_comment,
        'items', v_incoming_items_snapshot
    );

    IF v_operation_id IS NOT NULL THEN
        WITH normalized_items AS (
            SELECT jsonb_build_object(
                'product_id', operation_item.product_id,
                'price', operation_item.price,
                'measurements', (
                    SELECT COALESCE(jsonb_agg(measurement.object ORDER BY measurement.object::TEXT), '[]'::JSONB)
                    FROM (
                        SELECT jsonb_build_object(
                            'container_type_id', stored_measurement.container_type_id,
                            'custom_container_weight', stored_measurement.custom_container_weight,
                            'container_count', stored_measurement.container_count,
                            'gross_weight', stored_measurement.gross_weight
                        ) AS object
                        FROM public.measurements AS stored_measurement
                        WHERE stored_measurement.operation_item_id = operation_item.id
                    ) AS measurement
                )
            ) AS object
            FROM public.operation_items AS operation_item
            WHERE operation_item.operation_id = v_operation_id
        )
        SELECT COALESCE(jsonb_agg(object ORDER BY object::TEXT), '[]'::JSONB)
        INTO v_current_items_snapshot
        FROM normalized_items;

        v_current_snapshot := jsonb_build_object(
            'type', v_operation.type::TEXT,
            'client_id', v_operation.client_id,
            'client_name', NULLIF(btrim(v_operation.client_name), ''),
            'comment', NULLIF(btrim(v_operation.comment), ''),
            'items', v_current_items_snapshot
        );

        IF v_current_snapshot = v_incoming_snapshot THEN
            RETURN v_operation;
        END IF;

        UPDATE public.operations
        SET type = v_type,
            client_id = v_client_id,
            client_name = v_client_name,
            comment = v_comment,
            total_net_weight = v_total_net_weight,
            total_amount = v_total_amount,
            is_edited = TRUE,
            updated_at = now()
        WHERE id = v_operation_id
        RETURNING * INTO v_operation;

        DELETE FROM public.operation_items
        WHERE operation_id = v_operation_id;
    ELSE
        INSERT INTO public.operations (
            type,
            client_id,
            client_name,
            comment,
            total_net_weight,
            total_amount,
            updated_at
        )
        VALUES (
            v_type,
            v_client_id,
            v_client_name,
            v_comment,
            v_total_net_weight,
            v_total_amount,
            now()
        )
        RETURNING * INTO v_operation;

        v_operation_id := v_operation.id;
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(v_items)
    LOOP
        v_product_id := (v_item ->> 'product_id')::UUID;
        v_price := (v_item ->> 'price')::NUMERIC;

        INSERT INTO public.operation_items (operation_id, product_id, price)
        VALUES (v_operation_id, v_product_id, v_price)
        RETURNING id INTO v_operation_item_id;

        FOR v_measurement IN
            SELECT value FROM jsonb_array_elements(v_item -> 'measurements')
        LOOP
            INSERT INTO public.measurements (
                operation_item_id,
                container_type_id,
                custom_container_weight,
                container_count,
                gross_weight
            )
            VALUES (
                v_operation_item_id,
                NULLIF(v_measurement ->> 'container_type_id', '')::UUID,
                NULLIF(v_measurement ->> 'custom_container_weight', '')::NUMERIC,
                (v_measurement ->> 'container_count')::INTEGER,
                (v_measurement ->> 'gross_weight')::NUMERIC
            );
        END LOOP;
    END LOOP;

    RETURN v_operation;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_operation(JSONB) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.save_operation(JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.save_operation(JSONB) TO authenticated;
