# RaspberryPay — Architecture and Product Decisions

Действующие решения проекта. Исправленные ранние решения описывают текущий результат, а не историю изменений.

## Основная модель

**D-001.** Скорость и надежность оформления операций важнее количества функций.

**D-002.** Пользователь вводит фактические данные; приложение автоматически считает тару, чистый вес и сумму.

**D-003.** Карточка клиента необязательна; операция может хранить имя неизвестного контрагента.

**D-004.** Карточка клиента предназначена для постоянного контрагента, его операций, тегов, заметок и долгов.

**D-005.** Денежные и тарные долги хранятся явными client-scoped записями. Legacy `container_movements` не используется runtime UI.

**D-006.** При создании профиля пользователь получает редактируемый набор товаров и тары. Старые общие записи сохранены для совместимости.

**D-007.** Одна операция содержит несколько товаров.

**D-008.** Каждый товар содержит несколько взвешиваний.

**D-009.** Вес тары конкретного взвешивания — сумма обязательной primary row и дополнительных tare rows; net weight равен gross минус эта сумма.

**D-010.** `Своя тара` задается внутри операции optional именем и положительным весом единицы и не создает reference row.

**D-011.** Долги не выводятся автоматически из Payment-сущности: используются отдельные client money/container debt records; Payment в MVP отсутствует.

**D-012.** History → `Долги` остается Coming Soon. Текущие долги доступны в Client Card и Statistics.

**D-013.** Качество, сорт и продуктовые категории не являются обязательной частью operation MVP.

**D-014.** Планирование не закреплено как следующая функция; post-MVP приоритет определяется реальной обратной связью.

**D-015.** Операция — независимое событие. Объединение происходит только в представлениях History, Client Card, shift totals и Statistics.

**D-016.** Автосохранение drafts не реализовано и не считается обязательным post-MVP решением без подтвержденной проблемы.

## History и отображение

**D-017.** History предназначена для просмотра; редактирование использует заполненную operation form.

**D-018.** Действия редактирования/удаления доступны из контекстного меню операции.

**D-019.** Semantic edit помечает операцию `is_edited`; History показывает `Изменено`. Полный audit log не входит в MVP.

**D-020.** В multi-product operation каждый товар показывает собственные weight/amount. Смешанный общий вес не показывается; operation total — только сумма денег в выбранной currency.

**D-021.** History показывает product-level aggregates без старого правила «первые два взвешивания + раскрытие».

## Security и persistence

**D-022.** Telegram identity доверяется только после server-side проверки `Telegram.WebApp.initData`; `initDataUnsafe` не является credential.

**D-023.** Supabase Anonymous Auth — техническая session. Owner определяется `auth.uid() → app_users.auth_user_id → app_users.id`; frontend не задает trusted owner.

**D-024.** Root tables хранят `owner_id`; child ownership наследуется через parent FK.

**D-025.** Strict RLS является основной DB security boundary. Frontend-фильтрация не является защитой.

**D-026.** Canonical products/container types (`owner_id IS NULL`) readonly; custom rows доступны владельцу.

**D-027.** Operation aggregate `operations → operation_items → measurements → measurement_tares` сохраняется одной authenticated-only `SECURITY INVOKER` function `save_operation`; totals вычисляются server-side.

**D-028.** Semantic edit может заменить полный child snapshot внутри одной transaction. `position` сохраняет порядок; no-op edit не должен ложно менять состояние.

**D-029.** Удаление operation каскадно удаляет items, measurements и additional tares, но не shift.

**D-030.** Без доказанной потребности не добавляются service-role business RPC, custom JWT, child `owner_id`, event sourcing и отдельный idempotency subsystem.

**D-031.** MVP Statistics вычисляется из operations totals и текущих debt tables за `Сегодня / 7 дней / 30 дней`; отдельной statistics table нет.

## Post-security решения

**D-032.** Смена открывается и закрывается вручную; автоматического закрытия по календарной границе нет.

**D-033.** У owner одновременно не более одной active shift; забытая смена остается active и может пересекать полночь.

**D-034.** Новая operation относится к active shift, если явно не выбрано `Вне смены`; без active shift или с этим флагом `shift_id = NULL`.

**D-035.** Edit сохраняет исходный `shift_id`. Delete operation не удаляет shift; изменение/удаление operation закрытой смены отмечает смену `is_edited`.

**D-036.** History строится по календарным дням и ограниченному period query, а не по старым Today/Yesterday buttons или search UI.

**D-037.** Cross-midnight shift визуально пересекает соответствующие дни; каждый день показывает только созданные в нем operations, без дублирования.

**D-038.** Shift totals пересчитываются из operations и не содержат shift-level tare aggregate.

**D-039.** Primary tare хранится в `measurements`, additional tares — ordered rows в `measurement_tares`, owner наследуется через operation aggregate.

**D-040.** `Своя тара` остается operation-local и одинаково поддерживается primary/additional rows.

**D-041.** Currency хранится для каждого `app_users`; допустимы `$`, `BYN`, `Р`, default `BYN`. Она меняет отображение, не расчеты.

**D-042.** History Debts и dark theme представлены только как Coming Soon.

**D-043.** При изменении DB/Edge contract backend migration/function разворачивается и проверяется раньше зависящего frontend.

**D-044.** После фиксации MVP приоритет отдан исправлению ошибок, защите и целостности данных.

**D-045.** Будущие продуктовые изменения принимаются по реальной пользовательской обратной связи или явно подтвержденной необходимости.

**D-046.** Для initial user validation используется минимальная first-party telemetry в Supabase; сторонние analytics SDK не подключаются.

**D-047.** Usage Analytics v0.1 хранит только internal app user, whitelisted event type, timestamp и `last_seen_at`. Бизнес-payload, клиентские данные и Telegram identity в events не сохраняются; tracking не блокирует основной flow.

Мелкие CSS/UI исправления и последовательность отдельных commits в этот документ не добавляются.
