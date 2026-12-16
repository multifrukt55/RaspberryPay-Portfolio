# RaspberryPay — Database Schema

Документ описывает итоговую схему после всех migrations по 2 сентября 2026. Типы приведены компактно; constraints и policies определяются SQL-файлами в `supabase/migrations/`.

## Identity

### `app_users`

`id uuid PK`, уникальный `telegram_user_id bigint`, Telegram profile fields, уникальный nullable `auth_user_id uuid → auth.users`, nullable `display_name`, `currency text NOT NULL DEFAULT 'BYN'`, nullable `last_seen_at`, timestamps.

`currency` ограничена значениями `$`, `BYN`, `Р`. Прямое чтение/изменение валюты разрешено только authenticated session, у которой `auth_user_id = auth.uid()`. Остальной direct access deny-by-default.

`current_app_user_id()` возвращает internal owner для текущей проверенной Supabase session.

## Usage Analytics v0.1

### `user_activity_events`

`id uuid PK`, `app_user_id → app_users`, whitelisted `event_type`, `created_at`. Допустимы только `app_open`, `shift_open`, `shift_close`, `purchase_saved`, `sale_saved`, `client_created`. Таблица не содержит metadata или business payload.

RLS включен. Обычному frontend не выдан SELECT. Единственный frontend write path — authenticated-only `track_user_activity(event_type)`: hardened `SECURITY DEFINER` получает owner через `current_app_user_id()`, отклоняет неизвестный event и при `app_open` атомарно обновляет `last_seen_at`. `PUBLIC` и `anon` execute отозваны; caller не передает user id.

Индекс `(app_user_id, created_at DESC)` поддерживает просмотр активности пользователя. Read-only owner queries для daily active users и feature usage сохранены комментариями в migration.

## Owner-scoped roots

- `clients`: owner, name, phone, legacy nullable `category`, text `location`, notes, legacy debt summary fields, `archived`, timestamps.
- `operations`: owner, `Purchase|Sale`, nullable client, saved client name/comment, persisted total net weight/amount, paid amount, edit flag, nullable shift, timestamps.
- `shifts`: owner, opened/closed timestamps, closing note, `closing_note_seen_at`, edit flag, timestamps. Partial unique index разрешает одну открытую смену на owner.
- `client_tags`: owner, name/color/order/archive; normalized name unique per owner.
- `locations`: owner, name; normalized name unique per owner.
- `products`: nullable owner, name/archive. `NULL` owner означает canonical global row.
- `container_types`: nullable owner, name/weight/archive. `NULL` owner означает canonical global row.

Принадлежность записей ограничена политиками RLS. Новые операции используют активные позиции личных справочников. Общие записи без владельца сохранены для чтения старых операций.

## Operation aggregate

### `operation_items`

`id`, `operation_id → operations ON DELETE CASCADE`, `product_id`, legacy nullable `variety`, `price`, `position`. Позиция уникальна внутри операции.

### `measurements`

`id`, `operation_item_id → operation_items ON DELETE CASCADE`, nullable primary `container_type_id`, nullable custom tare weight/name, positive `container_count`, `gross_weight`, `position`. Позиция уникальна внутри item.

Базовая строка тары хранится здесь. Расчетные tare/net/amount измерения отдельно не дублируются.

### `measurement_tares`

`id`, `measurement_id → measurements ON DELETE CASCADE`, `position`, nullable `container_type_id`, nullable custom weight/name, positive `container_count`.

Строка использует либо reference container, либо положительный custom unit weight. Позиция уникальна внутри measurement. RLS наследует owner через `measurement → item → operation`; CRUD доступен только владельцу. Для reference type policy допускает активную owner-scoped строку согласно текущему persistence contract.

## Клиенты и долги

- `client_tag_links`: composite link client/tag; доступ только когда оба root принадлежат текущему owner.
- `client_money_debts`: client, side `me|client`, amount, comment, timestamps; owner наследуется от client.
- `client_container_debts`: client, container type, side `return|receive`, quantity, timestamps; owner наследуется от client.
- `clients.location` остается text, прямого FK на `locations` нет.

`container_movements` — legacy table. RLS включен, пользовательские policies отсутствуют, поэтому runtime frontend ее не использует.

## Смены

`operations.shift_id → shifts.id` nullable, без cascade. Trigger назначает открытую смену при insert, если транзакционный флаг `outside_shift` не установлен. При update перенос между сменами запрещен. Update/delete операции закрытой смены ставит `shifts.is_edited = true`.

`open_shift()` и `close_shift(note)` — owner-safe `SECURITY DEFINER` lifecycle functions с узкими authenticated grants. Закрывающая заметка может быть подтверждена как просмотренная.

## Atomic persistence

Текущий frontend вызывает `save_operation(p_payload jsonb, p_outside_shift boolean)`:

- функция `SECURITY INVOKER`, доступна только `authenticated`;
- запрещает security/shift identity в payload;
- получает owner через `current_app_user_id()`;
- проверяет ownership клиента и reference rows;
- сохраняет products, ordered measurements и additional tares одной transaction;
- пересчитывает persisted operation totals server-side;
- сохраняет shift membership на edit и полностью откатывается при ошибке.

Удаление одной `operations` каскадно удаляет `operation_items`, `measurements` и `measurement_tares`. `shifts` не удаляются.

## Statistics

Отдельной таблицы статистики нет. Периодные показатели считаются из `operations` totals, текущие долги — из debt tables под действующим RLS.
