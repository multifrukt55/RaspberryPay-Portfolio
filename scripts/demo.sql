-- Только для локального контейнера Portfolio после входа через браузер.
-- Запуск через bash scripts/portfolio.sh seed. Данные добавляются одной транзакцией.
BEGIN;

DO $$
DECLARE
    profile public.app_users;
BEGIN
    SELECT * INTO STRICT profile FROM public.app_users
    WHERE telegram_username = 'local-dev' AND telegram_user_id < 0
      AND auth_user_id IS NOT NULL AND display_name = 'Демо' AND currency = 'BYN'
    FOR UPDATE;
    PERFORM set_config('request.jwt.claim.sub', profile.auth_user_id::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', profile.auth_user_id, 'role', 'authenticated')::text, true);
EXCEPTION
    WHEN no_data_found OR too_many_rows THEN
        RAISE EXCEPTION 'Нужен ровно один локальный профиль с именем Демо и валютой BYN.';
END $$;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
    owner uuid := public.current_app_user_id();
    farm uuid; garden uuid; orchard uuid; market uuid;
    supplier uuid; buyer uuid;
    raspberry uuid; strawberry uuid; blueberry uuid;
    tray uuid; crate uuid;
    workday integer;
    shift_start timestamptz;
    gap interval;
    entry record;
    saved public.operations;
    -- Масса брутто, основная тара и дополнительные ящики.
    mixed jsonb;
BEGIN
    IF owner IS NULL OR EXISTS (SELECT FROM public.shifts WHERE owner_id = owner)
       OR EXISTS (SELECT FROM public.clients WHERE owner_id = owner)
       OR EXISTS (SELECT FROM public.operations WHERE owner_id = owner)
       OR EXISTS (SELECT FROM public.client_tags WHERE owner_id = owner)
       OR EXISTS (SELECT FROM public.locations WHERE owner_id = owner) THEN
        RAISE EXCEPTION 'Профиль не пуст. Новые записи не добавлены.';
    END IF;

    SELECT id INTO STRICT raspberry FROM public.products WHERE owner_id = owner AND name = 'Малина' AND NOT archived;
    SELECT id INTO STRICT strawberry FROM public.products WHERE owner_id = owner AND name = 'Клубника' AND NOT archived;
    SELECT id INTO STRICT blueberry FROM public.products WHERE owner_id = owner AND name = 'Голубика' AND NOT archived;
    SELECT id INTO STRICT tray FROM public.container_types WHERE owner_id = owner AND name = 'Шпилька' AND weight = 0.2 AND NOT archived;
    SELECT id INTO STRICT crate FROM public.container_types WHERE owner_id = owner AND name = 'Евротара' AND weight = 0.5 AND NOT archived;

    INSERT INTO public.locations(name) VALUES ('Росные Луга'), ('Липовая Гряда'), ('Садовый Бор');
    INSERT INTO public.clients(name, location, notes) VALUES
        ('Росная поляна', 'Росные Луга', 'Малину принимаем утром. Тару вернуть со следующей поставкой.') RETURNING id INTO farm;
    INSERT INTO public.clients(name, location, notes) VALUES
        ('Липовый сад', 'Липовая Гряда', 'Клубника в низких ящиках.') RETURNING id INTO garden;
    INSERT INTO public.clients(name, location, notes) VALUES
        ('Синий ручей', 'Садовый Бор', 'Голубика в оборотной таре.') RETURNING id INTO orchard;
    INSERT INTO public.clients(name, location, notes) VALUES
        ('Северный ряд', 'Садовый Бор', 'Оптовая отгрузка. Расчёт по партиям.') RETURNING id INTO market;
    INSERT INTO public.client_tags(name, color_key, sort_order) VALUES ('Поставщик', 'green', 1) RETURNING id INTO supplier;
    INSERT INTO public.client_tags(name, color_key, sort_order) VALUES ('Покупатель', 'blue', 2) RETURNING id INTO buyer;
    INSERT INTO public.client_tag_links(client_id, tag_id) VALUES
        (farm,supplier), (garden,supplier), (orchard,supplier), (market,buyer);

    mixed := jsonb_build_object('gross_weight', 22, 'container_type_id', tray, 'container_count', 5,
        'additional_tares', jsonb_build_array(jsonb_build_object('container_type_id', crate, 'container_count', 2)));

    -- Смещение дня, номер в смене, тип, клиент, товар, цена, брутто, вид и число ящиков.
    -- Каждая партия проходит через штатный расчёт save_operation.
    FOR workday IN REVERSE 2..0 LOOP
        PERFORM public.open_shift();
        shift_start := (current_date - workday) + time '08:00';
        gap := interval '100 minutes';
        IF workday = 0 THEN
            gap := least(interval '35 minutes', (now() - date_trunc('day',now())) / 6);
            shift_start := now() - gap * 5;
        END IF;
        FOR entry IN SELECT * FROM (VALUES
            (2,1,'Purchase',farm,    raspberry,  6.5, 62,  tray, 10),
            (2,2,'Purchase',orchard, blueberry,  8.5, 39,  crate, 6),
            (2,3,'Sale',    market,  raspberry,  8,   60,  crate,10),
            (1,1,'Purchase',garden,  strawberry, 5.5, 76,  tray, 10),
            (1,2,'Purchase',farm,    raspberry,  6.5, 52,  tray, 10),
            (1,3,'Sale',    market,  strawberry, 7,   70,  crate,10),
            (0,1,'Purchase',garden,  strawberry, 5,   100, tray, 10),
            (0,2,'Purchase',orchard, blueberry,  9,   33,  crate, 6),
            (0,3,'Sale',    market,  strawberry, 6.5, 65,  crate,10),
            (0,4,'Purchase',farm,    raspberry,  6.5, 21,  tray,  5)
        ) AS r(days_ago,seq,kind,client,product,price,gross,box,qty)
        WHERE days_ago = workday ORDER BY seq LOOP
            saved := public.save_operation(jsonb_build_object(
                'type',entry.kind, 'client_id',entry.client,
                'client_name',(SELECT name FROM public.clients WHERE id = entry.client),
                'items', jsonb_build_array(jsonb_build_object(
                    'product_id',entry.product, 'price',entry.price,
                    'measurements', CASE WHEN workday = 0 AND entry.seq = 4
                        THEN jsonb_build_array(mixed) ELSE '[]'::jsonb END ||
                        jsonb_build_array(jsonb_build_object('gross_weight', entry.gross,
                          'container_type_id',entry.box,'container_count',entry.qty))
                )) || CASE WHEN workday IN (1,2) AND entry.kind = 'Sale' THEN
                    jsonb_build_array(jsonb_build_object(
                        'product_id',CASE WHEN workday = 2 THEN blueberry ELSE raspberry END,
                        'price',CASE WHEN workday = 2 THEN 10.5 ELSE 8 END,
                        'measurements',jsonb_build_array(jsonb_build_object(
                           'gross_weight',CASE WHEN workday = 2 THEN 33 ELSE 48 END,
                           'container_type_id',crate,'container_count',6))
                    )) ELSE '[]'::jsonb END
            ), false);
            UPDATE public.operations SET created_at = shift_start + gap * entry.seq,
                updated_at = shift_start + gap * entry.seq WHERE id = saved.id;
        END LOOP;
        IF workday > 0 THEN PERFORM public.close_shift(NULL::text); END IF;
    END LOOP;

    -- Проверка эталонных итогов откатывает весь набор при расхождении.
    IF (SELECT count(*) FROM public.operations WHERE owner_id = owner) <> 10
       OR NOT EXISTS (SELECT FROM public.operations WHERE owner_id = owner AND type = 'Purchase'
           GROUP BY type HAVING sum(total_net_weight) = 388 AND sum(total_amount) = 2448)
       OR NOT EXISTS (SELECT FROM public.operations WHERE owner_id = owner AND type = 'Sale'
           GROUP BY type HAVING sum(total_net_weight) = 255 AND sum(total_amount) = 1960)
       OR NOT EXISTS (SELECT FROM public.operations WHERE owner_id = owner AND client_id = garden
           AND total_net_weight = 98 AND total_amount = 490)
       OR saved.total_net_weight <> 40 OR saved.total_amount <> 260 THEN
        RAISE EXCEPTION 'Расчёты не совпали с контрольными значениями. Набор отменён.';
    END IF;

    INSERT INTO public.client_money_debts(client_id,side,amount,comment) VALUES
        (farm,'me',120,'Остаток за малину'), (market,'client',150,'Остаток за клубнику');
    INSERT INTO public.client_container_debts(client_id,container_type_id,side,quantity) VALUES
        (farm,tray,'return',5), (market,crate,'receive',6);
END $$;
RESET ROLE;

-- Даты демонстрационных смен. У обычной роли нет прямого UPDATE на shifts.
WITH times AS (
    SELECT shift_id, min(created_at) AS first_op, max(created_at) AS last_op
    FROM public.operations WHERE owner_id = public.current_app_user_id() GROUP BY shift_id
)
UPDATE public.shifts AS s
SET opened_at = greatest(date_trunc('day',first_op), first_op - interval '15 minutes'),
    created_at = greatest(date_trunc('day',first_op), first_op - interval '15 minutes'),
    closed_at = CASE WHEN s.closed_at IS NOT NULL THEN last_op + interval '45 minutes' END,
    updated_at = CASE WHEN s.closed_at IS NOT NULL THEN last_op + interval '45 minutes' ELSE now() END
FROM times WHERE s.id = times.shift_id AND s.owner_id = public.current_app_user_id();

SET LOCAL ROLE authenticated;
SELECT type, count(*) AS operations, sum(total_net_weight) AS kg, sum(total_amount) AS byn
FROM public.operations WHERE owner_id = public.current_app_user_id() GROUP BY type ORDER BY type;
COMMIT;
